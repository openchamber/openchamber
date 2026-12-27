use std::cell::RefCell;
use std::collections::{BTreeSet, HashMap, HashSet};

use nsh_core::prelude::*;
use opencode_kit::client::Server;
use opencode_kit::model;
use serde_json::Value;
use tokio::sync::Semaphore;

use crate::app_window;
use crate::routes::{ControlEvent, Query};
#[cfg(not(target_arch = "wasm32"))]
use crate::routes::Client;

#[cfg(not(target_arch = "wasm32"))]
use super::off_thread;
use super::session_events::{Change, Lists, Log, SessionEvent, patch_row};
use super::connection::{self, Here, PerLine};
use super::{SessionRow, hub_get, next_number, now_ms, publish, session_row, shared, take_over, update_session_lists, with_store};

#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct Projects {
    /// Whether the hub returned a project catalog.
    pub loaded: bool,
    /// The hub's registered projects.
    pub items: Vec<ProjectRow>,
}

#[derive(Clone, Debug, PartialEq, JsObject, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectRow {
    /// Stable project identifier.
    pub id: String,
    /// Hub directory key of the project.
    pub path: String,
    /// The label set in settings, when present.
    pub label: Option<String>,
    /// Configured project glyph.
    pub icon: Option<String>,
    /// Configured glyph color.
    pub color: Option<String>,
    /// Background behind a custom icon.
    pub icon_background: Option<String>,
    /// Image metadata from the hub.
    pub icon_image: Option<ProjectImage>,
}

#[derive(Clone, Debug, PartialEq, JsObject, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectImage {
    /// Content type stored with the project.
    pub mime: String,
    /// Cache revision of the image.
    pub updated_at: f64,
}

#[derive(Clone, Debug, Default, PartialEq, JsObject, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenSettings {
    /// The chosen theme identifier.
    pub theme_id: Option<String>,
    /// The chosen theme variant.
    pub theme_variant: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct WorkspaceSettings {
    /// Screen settings, once fetched.
    pub settings: Option<ScreenSettings>,
}

#[derive(Clone, Debug, PartialEq, JsObject)]
pub struct DirectorySessions {
    /// The directory this page belongs to.
    pub directory: String,
    /// Loaded sessions, newest first.
    pub items: Vec<SessionRow>,
    /// Cursor if more sessions are available.
    pub cursor: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct SessionsByDirectory {
    /// One entry for each directory with a successful load.
    pub entries: Vec<DirectorySessions>,
}

/// One session's latest metadata change the server announced.
#[derive(Clone, Debug, PartialEq, JsObject)]
pub struct SessionMetadataChange {
    /// The session's id.
    pub session_id: String,
    /// Its whole metadata as compact JSON.
    pub metadata: String,
    /// The change's place in the order of announced changes.
    pub revision: f64,
}

/// The metadata changes the server announced (`openchamber:session-metadata`),
/// the latest one of each session.
#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct SessionMetadataChanges {
    /// The latest change of each session.
    pub items: Vec<SessionMetadataChange>,
    /// The newest change's revision; 0 before any.
    pub revision: f64,
}

impl SessionMetadataChanges {
    fn record(&mut self, updates: &HashMap<String, String>) {
        for (session_id, metadata) in updates {
            self.revision = next_number();
            let change = SessionMetadataChange { session_id: session_id.clone(), metadata: metadata.clone(), revision: self.revision };
            upsert(&mut self.items, |item| item.session_id == *session_id, change);
        }
    }

    /// A load that started at revision `started` read the server before every
    /// later change: those rows take the change's metadata instead.
    fn reconcile(&self, rows: &mut [SessionRow], started: f64) {
        for row in rows {
            if let Some(change) = self.items.iter().find(|item| item.session_id == row.id && item.revision > started) {
                row.metadata = Some(change.metadata.clone());
            }
        }
    }
}

/// Where a session read began among the announced changes: what came later is newer than its answer.
#[derive(Clone, Copy, Default)]
pub(super) struct ReadMark {
    metadata: f64,
    events: u64,
}

pub(super) fn read_mark() -> ReadMark {
    ReadMark {
        metadata: shared::<SessionMetadataChanges>().with_untracked(|changes| changes.revision),
        events: SESSION_EVENTS.with_borrow(Log::mark),
    }
}

pub(super) fn reconcile_metadata(rows: &mut [SessionRow], started: ReadMark) {
    shared::<SessionMetadataChanges>().with_untracked(|changes| changes.reconcile(rows, started.metadata));
}

/// Brings one directory's pages up to what the server announced since their read began.
fn reconcile_pages(started: ReadMark, active: &mut DirectorySessions, archived: &mut DirectorySessions, held: Option<&DirectorySessions>) {
    SESSION_EVENTS.with_borrow(|log| log.reconcile(started.events, active, archived, held));
    reconcile_metadata(&mut active.items, started);
    reconcile_metadata(&mut archived.items, started);
}

#[derive(Clone, Debug, PartialEq, JsObject)]
pub struct SessionParent {
    /// A child session.
    pub id: String,
    /// The session it belongs to.
    pub parent: String,
}

/// A session event as the server sent it, for the stores TSX shares with React.
#[derive(Clone, Debug, PartialEq, JsObject)]
pub struct SessionEventNotice {
    /// The event's type, as `session.renamed`.
    pub kind: String,
    /// Its data as JSON, with `eventCreated` and `eventLocation` beside it.
    pub data: String,
    /// The session's parent, when it is a known child.
    pub parent_id: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct ArchivedSessions {
    /// One entry for each directory whose archived sessions were loaded.
    pub entries: Vec<DirectorySessions>,
}

#[derive(Clone, Debug, PartialEq, JsObject)]
pub struct OpencodeProject {
    /// OpenCode's project id.
    pub id: String,
    /// Its worktree (the repository root OpenCode keys it by).
    pub worktree: String,
    /// Its version control, `git` for a repository.
    pub vcs: Option<String>,
}

fn opencode_projects_of(response: &Value) -> Option<Vec<OpencodeProject>> {
    let list = response.get("data").unwrap_or(response).as_array()?;
    Some(list.iter().filter_map(|item| {
        Some(OpencodeProject {
            id: item.get("id")?.as_str()?.to_owned(),
            worktree: item.get("canonical").and_then(Value::as_str).unwrap_or_default().to_owned(),
            vcs: item.get("vcs").and_then(Value::as_str).map(str::to_owned),
        })
    }).collect())
}

#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct OpencodeProjects {
    /// Whether the list was read.
    pub loaded: bool,
    /// OpenCode's projects.
    pub items: Vec<OpencodeProject>,
}

#[derive(Clone, Debug, PartialEq, JsObject, serde::Deserialize)]
pub struct WorktreeRow {
    /// Hub directory key of the worktree.
    pub path: String,
    /// Branch checked out in this worktree.
    pub branch: String,
    /// Worktree HEAD commit.
    pub head: String,
    /// User-visible title, when set.
    pub title: Option<String>,
}

#[derive(Clone, Debug, PartialEq, JsObject)]
pub struct DirectoryGit {
    /// The directory this snapshot belongs to.
    pub directory: String,
    /// Current branch in the directory.
    pub branch: String,
    /// Whether Git reports the directory clean.
    pub clean: bool,
    /// Known worktrees of the directory's repository.
    pub worktrees: Vec<WorktreeRow>,
}

#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct GitByDirectory {
    /// One Git snapshot per directory with a successful load.
    pub entries: Vec<DirectoryGit>,
}

#[derive(serde::Deserialize)]
struct SettingsDocument {
    #[serde(flatten)]
    screen: ScreenSettings,
    #[serde(default)]
    projects: Vec<ProjectRow>,
}

#[derive(Default)]
struct Reads {
    next: u64,
    pending: HashMap<(Resource, String), u64>,
    dirty_sessions: HashSet<(Resource, String)>,
    active_waiters: HashMap<String, Vec<tokio::sync::oneshot::Sender<()>>>,
}

#[derive(Copy, Clone, Hash, PartialEq, Eq)]
enum Resource {
    Settings,
    Sessions,
    Git,
}

/// How many folders of one server are read at a time. One that hangs holds up only its own.
struct Slots(std::rc::Rc<Semaphore>);

impl Default for Slots {
    fn default() -> Self {
        Self(std::rc::Rc::new(Semaphore::new(6)))
    }
}

fn startup_slots() -> std::rc::Rc<Semaphore> {
    STARTUP_SLOTS.with_borrow(|slots| slots.0.clone())
}

#[derive(PartialEq, Debug)]
enum SessionReadResult {
    Publish,
    Retry,
    Superseded,
}

impl Reads {
    #[cfg(any(target_arch = "wasm32", test))]
    fn invalidate_pending_session_reads(&mut self) {
        self.dirty_sessions.extend(self.pending.keys().filter(|(resource, _)| {
            *resource == Resource::Sessions
        }).cloned());
    }

    fn invalidate_session_read(&mut self, directory: &str) -> bool {
        let key = (Resource::Sessions, directory.to_owned());
        if !self.pending.contains_key(&key) {
            return false;
        }
        self.dirty_sessions.insert(key);
        true
    }

    fn take_dirty_session_read(&mut self, key: &(Resource, String), id: u64) -> bool {
        self.pending.get(key) == Some(&id) && self.dirty_sessions.remove(key)
    }

    fn complete_session_read(&mut self, key: &(Resource, String), id: u64) -> SessionReadResult {
        if self.pending.get(key) != Some(&id) {
            return SessionReadResult::Superseded;
        }
        if self.dirty_sessions.remove(key) {
            return SessionReadResult::Retry;
        }
        self.remove(key);
        SessionReadResult::Publish
    }

    fn remove(&mut self, key: &(Resource, String)) {
        self.pending.remove(key);
        self.dirty_sessions.remove(key);
        if key.0 == Resource::Sessions {
            for waiter in self.active_waiters.remove(&key.1).unwrap_or_default() {
                let _ = waiter.send(());
            }
        }
    }
}

thread_local! {
    static READS: PerLine<Reads> = PerLine::default();
    static STARTUP_SLOTS: PerLine<Slots> = PerLine::default();
    static SESSION_EVENTS: PerLine<Log> = PerLine::default();
    static EVENT_LISTENERS: RefCell<Listeners> = RefCell::default();
    static FILE_LISTENERS: RefCell<Listeners> = RefCell::default();
    static CATALOG_LISTENERS: RefCell<Listeners> = RefCell::default();
    static BACKGROUND_LISTENERS: RefCell<Listeners> = RefCell::default();
    static SESSION_FOLLOWERS: RefCell<Listeners> = RefCell::default();
    static FIRST_ROOT_PAGE: PerLine<Option<RootPreview>> = PerLine::default();
}

/// Those who listen, each with its number, its window and what it asked for.
type Listeners = (u32, Vec<(u32, u32, String, Callback<Vec<SessionEventNotice>>)>);

/// Adds `listener` for this window, which hears the server it is on.
fn listen(listeners: &'static std::thread::LocalKey<RefCell<Listeners>>, what: String, listener: Callback<Vec<SessionEventNotice>>) -> Stop {
    let id = listeners.with_borrow_mut(|(next, listeners)| {
        *next += 1;
        listeners.push((*next, app_window::id(), what, listener));
        *next
    });
    app_window::stop(move || listeners.with_borrow_mut(|(_, listeners)| listeners.retain(|(held, ..)| *held != id)))
}

/// Runs `f` with those who listen in the windows on the server of now.
fn for_listeners(listeners: &'static std::thread::LocalKey<RefCell<Listeners>>, mut f: impl FnMut(&str, &Callback<Vec<SessionEventNotice>>)) {
    let windows = connection::windows();
    listeners.with_borrow(|(_, listeners)| {
        for (_, _, what, listener) in listeners.iter().filter(|(_, window, ..)| windows.contains(window)) {
            f(what, listener);
        }
    });
}

fn post(listeners: &'static std::thread::LocalKey<RefCell<Listeners>>, notices: &[SessionEventNotice]) {
    if !notices.is_empty() {
        for_listeners(listeners, |_, listener| listener.post(notices.to_vec()));
    }
}

fn begin(resource: Resource, key: &str) -> u64 {
    READS.with_borrow_mut(|reads| {
        reads.next += 1;
        reads.pending.insert((resource, key.to_owned()), reads.next);
        reads.next
    })
}

fn finish(resource: Resource, key: String, id: u64) -> bool {
    READS.with_borrow_mut(|reads| {
        let key = (resource, key);
        if reads.pending.get(&key) != Some(&id) {
            return false;
        }
        reads.remove(&key);
        true
    })
}

fn upsert<T: PartialEq>(entries: &mut Vec<T>, same_key: impl Fn(&T) -> bool, next: T) {
    if let Some(item) = entries.iter_mut().find(|item| same_key(item)) {
        *item = next;
    } else {
        entries.push(next);
    }
}

/// Empties what this window showed of the server it left.
pub(super) fn forget_window() {
    fn empty<T: Clone + Default + PartialEq + 'static>() {
        let own = shared::<T>();
        if own.with_untracked(|value| *value != T::default()) {
            own.set(T::default());
        }
    }
    empty::<Projects>();
    empty::<WorkspaceSettings>();
    empty::<SessionsByDirectory>();
    empty::<ArchivedSessions>();
    empty::<GitByDirectory>();
    empty::<OpencodeProjects>();
    empty::<CachedChildLinks>();
    let revision = shared::<SessionMetadataChanges>().with_untracked(|changes| changes.revision);
    shared::<SessionMetadataChanges>().set(SessionMetadataChanges { items: Vec::new(), revision });
    let revision = next_number() as u32;
    shared::<TerminalRevision>().set(TerminalRevision { revision });
    shared::<ThemeRevision>().set(ThemeRevision { revision });
}

/// Fills this window with what the others on its server show.
pub(super) fn take_over_all() {
    take_over::<Projects>();
    take_over::<WorkspaceSettings>();
    take_over::<SessionsByDirectory>();
    take_over::<ArchivedSessions>();
    take_over::<GitByDirectory>();
    take_over::<OpencodeProjects>();
    take_over::<CachedChildLinks>();
    take_over::<SessionMetadataChanges>();
}

pub(super) fn forget_connection(number: u64) {
    READS.forget(number);
    STARTUP_SLOTS.forget(number);
    SESSION_EVENTS.forget(number);
    FIRST_ROOT_PAGE.forget(number);
}

#[cfg(test)]
pub(super) fn fill_for_test() {
    begin(Resource::Git, "/first");
    publish(Projects { loaded: true, items: Vec::new() });
    publish(SessionsByDirectory { entries: vec![DirectorySessions { directory: "/first".into(), items: Vec::new(), cursor: None }] });
    publish(ArchivedSessions { entries: vec![DirectorySessions { directory: "/first".into(), items: Vec::new(), cursor: None }] });
    publish(OpencodeProjects { loaded: true, items: Vec::new() });
}

#[cfg(test)]
pub(super) fn is_empty_for_test() -> bool {
    READS.with_borrow(|reads| reads.pending.is_empty())
        && shared::<Projects>().with_untracked(|value| *value == Projects::default())
        && shared::<SessionsByDirectory>().with_untracked(|value| value.entries.is_empty())
        && shared::<ArchivedSessions>().with_untracked(|value| value.entries.is_empty())
        && shared::<OpencodeProjects>().with_untracked(|value| *value == OpencodeProjects::default())
}

/// Project and directory snapshots read by the screens on demand.
#[module]
pub struct Workspace;

pub(super) fn invalidate_terminals() {
    let revision = next_number() as u32;
    publish(TerminalRevision { revision });
}

pub(super) fn invalidate_themes() {
    let revision = next_number() as u32;
    publish(ThemeRevision { revision });
}

#[derive(Clone, Default, PartialEq, JsObject)]
pub struct ThemeRevision {
    pub revision: u32,
}

#[derive(Clone, Default, PartialEq, JsObject)]
pub struct TerminalRevision {
    /// Advances on a control-stream ready or terminal lifecycle notification.
    pub revision: u32,
}

#[module]
impl Workspace {
    /// Reads a registered project's current icon with the connected hub's credentials.
    pub async fn project_image(id: String, theme: String, color: String) -> Result<String, String> {
        let image = shared::<Projects>().with_untracked(|projects| {
            projects.items.iter().find(|project| project.id == id)?.icon_image.clone()
        }).ok_or("no project image")?;
        let server = with_store(|store| store.server.clone()).ok_or("not connected")?;
        let path = format!("/api/projects/{}/icon?v={}&theme={}&iconColor={}",
            super::encode(&id), image.updated_at, super::encode(&theme), super::encode(&color));
        let bytes = read_project_image(server, path).await?;
        Ok(opencode_kit::client::data_url(&image.mime, &bytes))
    }
    /// Invalidation, never terminal output or a persisted activity estimate.
    pub fn terminal_revision(_cx: &mut ModuleCx) -> Signal<TerminalRevision> { shared() }

    /// Advances on a control-stream ready or a theme library change.
    pub fn theme_revision(_cx: &mut ModuleCx) -> Signal<ThemeRevision> { shared() }

    /// The terminal authority for this hub; parsed by the shared terminal list reader.
    pub async fn terminal_sessions() -> Result<String, String> {
        let server = with_store(|store| store.server.clone()).ok_or("not connected")?;
        let mut query = Query::default();
        query.push("cwd", "");
        let path = crate::routes::route_path("/api/terminal/sessions", &[], &query).map_err(|error| error.to_string())?;
        Ok(hub_get(&server, &path).await?.to_string())
    }
    /// Projects registered in the hub's OpenChamber settings.
    pub fn projects(_cx: &mut ModuleCx) -> Signal<Projects> {
        shared()
    }

    /// Screen settings, without connection credentials or provider secrets.
    pub fn settings(_cx: &mut ModuleCx) -> Signal<WorkspaceSettings> {
        shared()
    }

    /// Session pages loaded for each directory.
    pub fn sessions(_cx: &mut ModuleCx) -> Signal<SessionsByDirectory> {
        shared()
    }

    /// The latest metadata the server announced for each session.
    pub fn session_metadata(_cx: &mut ModuleCx) -> Signal<SessionMetadataChanges> {
        shared()
    }

    /// Tells `listener` the events that change a session's record, in the order the server sent them.
    pub fn subscribe_session_events(#[args(events)] listener: Callback<Vec<SessionEventNotice>>) -> Stop {
        listen(&EVENT_LISTENERS, String::new(), listener)
    }

    /// Tells `listener` the events that may change files on disk, in the order the server sent them: a watched file's
    /// change, and the start, call and end of tools, steps and shell commands. What a tool printed is left out.
    pub fn subscribe_file_events(#[args(events)] listener: Callback<Vec<SessionEventNotice>>) -> Stop {
        listen(&FILE_LISTENERS, String::new(), listener)
    }

    /// Tells `listener` the events that change a catalog, an isolated space or the installed OpenCode, in the order the server sent them.
    pub fn subscribe_catalog_events(#[args(events)] listener: Callback<Vec<SessionEventNotice>>) -> Stop {
        listen(&CATALOG_LISTENERS, String::new(), listener)
    }

    /// Tells `listener` the events that start and end background commands and image jobs, in the order the server sent
    /// them. What a tool printed is left out.
    pub fn subscribe_background_events(#[args(events)] listener: Callback<Vec<SessionEventNotice>>) -> Stop {
        listen(&BACKGROUND_LISTENERS, String::new(), listener)
    }

    /// Tells `listener` every event of session `id`, streamed text included, in the order the server sent them: those of one drain of the stream in one call.
    pub fn follow_session_events(id: String, #[args(events)] listener: Callback<Vec<SessionEventNotice>>) -> Stop {
        listen(&SESSION_FOLLOWERS, id, listener)
    }

    /// The sessions among `ids` that are known children, as `id` and `parent` pairs.
    pub fn parents_of(ids: Vec<String>, _cx: &mut ModuleCx) -> Vec<SessionParent> {
        ids.into_iter().filter_map(|id| known_parent(&id).map(|parent| SessionParent { id, parent })).collect()
    }

    /// Git status and worktrees loaded for each directory.
    pub fn git(_cx: &mut ModuleCx) -> Signal<GitByDirectory> {
        shared()
    }

    /// Refreshes screen settings and the project catalogue from the same snapshot.
    pub async fn load_settings() -> Result<(), String> {
        connection::bound_shared(async move {
        let server = with_store(|store| store.server.clone()).ok_or("not connected")?;
        let id = begin(Resource::Settings, "");
        let answer: Result<SettingsDocument, String> = hub_get(&server, "/api/config/settings").await
            .and_then(|response| serde_json::from_value(response).map_err(|err| err.to_string()));
        if finish(Resource::Settings, String::new(), id) {
            let settings = answer?;
            batch(|| {
                publish(Projects { loaded: true, items: settings.projects });
                publish(WorkspaceSettings { settings: Some(settings.screen) });
            });
        }
        Ok(())
        }).await?
    }

    /// Loads active sessions for directory bootstrap without waiting on sidebar enrichment.
    pub async fn load_sessions(directory: String) -> Result<(), String> {
        connection::bound_shared(async move {
        let mut joined = false;
        while let Some(active) = READS.with_borrow_mut(|reads| {
            if !reads.pending.contains_key(&(Resource::Sessions, directory.clone())) {
                return None;
            }
            let (send, receive) = tokio::sync::oneshot::channel();
            reads.active_waiters.entry(directory.clone()).or_default().push(send);
            Some(receive)
        }) {
            joined = active.await.is_ok();
        }
        if joined && shared::<SessionsByDirectory>().with_untracked(|state| state.entries.iter().any(|entry| entry.directory == directory)) {
            return Ok(());
        }
        let failed = load_sidebar_session_pages(vec![directory], false).await?;
        failed.into_iter().next().map_or(Ok(()), |directory| Err(format!("Could not load sessions for {directory}")))
        }).await?
    }

    /// Loads the sidebar's ordered active scopes before starting background reads.
    pub async fn load_sidebar_sessions(directories: Vec<String>) -> Result<Vec<String>, String> {
        connection::bound_shared(load_sidebar_session_pages(directories, true)).await?
    }

    /// Makes the selected project's first active rows visible while topology loads.
    pub async fn load_sidebar_preview(directory: String) -> Result<(), String> {
        connection::bound_shared(read_sidebar_preview(directory)).await?
    }

    /// Refreshes both sidebar lists, reporting an error if either read failed.
    /// For a machine, supply the hub's `/nodes/<id>/...` directory key.
    pub async fn refresh_sessions(directory: String) -> Result<(), String> {
        let failed = connection::bound_shared(load_sidebar_session_pages(vec![directory], true)).await??;
        failed.into_iter().next().map_or(Ok(()), |directory| Err(format!("Could not refresh sessions for {directory}")))
    }

    /// Archived root sessions loaded per directory.
    pub fn archived_sessions(_cx: &mut ModuleCx) -> Signal<ArchivedSessions> {
        shared()
    }

    /// Reads the child sessions of each parent and adds them to
    /// `sessions()` under their own directory, beside the roots.
    pub async fn load_children(parent_ids: Vec<String>) -> Result<(), String> {
        connection::bound_shared(async move {
        let server = with_store(|store| store.server.clone()).ok_or("not connected")?;
        let started = read_mark();
        let mut children = Vec::new();
        let cached = shared::<CachedChildLinks>().get_untracked();
        let links = if cached.server == server.base {
            cached.links
        } else {
            read_child_index(&server).await.map(|index| index.links).unwrap_or_default()
        };
        for parent in parent_ids {
            let home = super::in_session_folder(server.clone(), &parent);
            let base = format!("/api/session?parentID={}&order=desc&limit=100", super::encode(&parent));
            let mut path = base.clone();
            let mut cursors = HashSet::new();
            let mut loaded = HashSet::new();
            loop {
                let page = session_page("", hub_get(&home, &path).await?)?;
                children.extend(page.items.into_iter().filter(|child| loaded.insert(child.id.clone())));
                let Some(cursor) = page.cursor else { break };
                if !cursors.insert(cursor.clone()) {
                    return Err("Child session cursor repeated".into());
                }
                path = format!("{base}&cursor={}", super::encode(&cursor));
            }
            for (id, owner) in &links {
                if owner == &parent && !loaded.contains(id) {
                    let path = format!("/api/session/{}", super::encode(id));
                    let home = super::in_session_folder(server.clone(), id);
                    if let Ok(response) = hub_get(&home, &path).await {
                        let row = listed_row(response.get("data").unwrap_or(&response));
                        if row.id == *id {
                            children.push(row);
                        }
                    }
                }
            }
        }
        // As one page of nowhere: a child deleted, archived or renamed meanwhile is not brought back.
        let mut page = DirectorySessions { directory: String::new(), items: children, cursor: None };
        let mut gone = DirectorySessions { directory: String::new(), items: Vec::new(), cursor: None };
        reconcile_pages(started, &mut page, &mut gone, None);
        let children = page.items;
        if !with_store(|store| store.server.base == server.base).unwrap_or(false) {
            return Err("Session runtime changed".into());
        }
        let mut state = shared::<SessionsByDirectory>().get_untracked();
        for child in children {
            let directory = child.directory.clone();
            match state.entries.iter_mut().find(|entry| entry.directory == directory) {
                Some(entry) => match entry.items.iter_mut().find(|item| item.id == child.id) {
                    Some(item) => *item = child,
                    None => entry.items.push(child),
                },
                None => state.entries.push(DirectorySessions { directory, items: vec![child], cursor: None }),
            }
        }
        publish(state);
        super::session_folders_listed();
        Ok(())
        }).await?
    }

    /// OpenCode's own projects (id and worktree), once `load_opencode_projects` read them.
    pub fn opencode_projects(_cx: &mut ModuleCx) -> Signal<OpencodeProjects> {
        shared()
    }

    /// Reads OpenCode's project list through the hub.
    pub async fn load_opencode_projects() -> Result<(), String> {
        connection::bound_shared(async move {
        let server = with_store(|store| store.server.clone()).ok_or("not connected")?;
        let response = hub_get(&server, "/api/project").await?;
        let items = opencode_projects_of(&response).ok_or("project list has no data array")?;
        publish(OpencodeProjects { loaded: true, items });
        Ok(())
        }).await?
    }

    /// Reads Git status and worktrees for one directory through the hub.
    pub async fn load_git(directory: String) -> Result<(), String> {
        connection::bound_shared(async move {
        if directory.is_empty() {
            return Err("a project directory is required".into());
        }
        let server = with_store(|store| store.server.clone()).ok_or("not connected")?;
        let id = begin(Resource::Git, &directory);
        let answer = fetch_workspace_git(server, &directory).await;
        if finish(Resource::Git, directory.clone(), id) {
            let (status, mut worktrees) = answer?;
            scope_worktrees(&directory, &mut worktrees).map_err(|err| err.to_string())?;
            let mut state = shared::<GitByDirectory>().get_untracked();
            upsert(&mut state.entries, |item| item.directory == directory, DirectoryGit {
                directory: directory.clone(), branch: status.current, clean: status.is_clean, worktrees,
            });
            publish(state);
        }
        Ok(())
        }).await?
    }
}

type WorkspaceGit = (crate::routes::GetGitStatusResponse, Vec<WorktreeRow>);

#[cfg(not(target_arch = "wasm32"))]
async fn read_project_image(server: Server, path: String) -> Result<Vec<u8>, String> {
    off_thread(move || server.get_bytes(&path).map_err(|error| error.to_string())).await?
}

#[cfg(target_arch = "wasm32")]
async fn read_project_image(server: Server, path: String) -> Result<Vec<u8>, String> {
    let url = format!("{}{path}", server.base.trim_end_matches('/'));
    let answer = super::page_fetch::send(&server, "GET", &url, &[], None, std::time::Duration::from_secs(60), 64 << 20).await?;
    if !answer.ok() {
        return Err(format!("GET {path}: HTTP {}", answer.status));
    }
    Ok(answer.body)
}

#[cfg(not(target_arch = "wasm32"))]
async fn fetch_workspace_git(server: Server, directory: &str) -> Result<WorkspaceGit, String> {
    let mut query = Query::default();
    query.push("directory", directory);
    off_thread(move || -> Result<_, crate::routes::Error> {
        let client = Client::from_hub(server);
        Ok((client.get_git_status(&query)?, client.read_worktrees(&query)?))
    }).await?.map_err(|err| err.to_string())
}

#[cfg(target_arch = "wasm32")]
async fn fetch_workspace_git(server: Server, directory: &str) -> Result<WorkspaceGit, String> {
    use std::future::{Future, poll_fn};
    use std::task::Poll;
    let mut query = Query::default();
    query.push("directory", directory);
    let route = |path| crate::routes::route_path(path, &[], &query).map_err(|err| err.to_string());
    let status_path = route("/api/git/status")?;
    let worktrees_path = route("/api/git/worktrees")?;
    let mut status_read = std::pin::pin!(hub_get(&server, &status_path));
    let mut worktrees_read = std::pin::pin!(hub_get(&server, &worktrees_path));
    let (mut status, mut worktrees) = (None, None);
    let (status, worktrees) = poll_fn(|cx| {
        if status.is_none() && let Poll::Ready(answer) = status_read.as_mut().poll(cx) {
            status = Some(answer);
        }
        if worktrees.is_none() && let Poll::Ready(answer) = worktrees_read.as_mut().poll(cx) {
            worktrees = Some(answer);
        }
        match (status.take(), worktrees.take()) {
            (Some(status), Some(worktrees)) => Poll::Ready((status, worktrees)),
            (next_status, next_worktrees) => {
                status = next_status;
                worktrees = next_worktrees;
                Poll::Pending
            }
        }
    }).await;
    Ok((serde_json::from_value(status?).map_err(|err| err.to_string())?,
        serde_json::from_value(worktrees?).map_err(|err| err.to_string())?))
}

fn scope_worktrees(directory: &str, worktrees: &mut [WorktreeRow]) -> Result<(), crate::routes::Error> {
    if let Some(key) = directory.strip_prefix("/nodes/") {
        let node = key.split('/').next().unwrap_or_default();
        // This Git endpoint returns machine paths as-is, unlike the session
        // routes where the hub rewrites directory keys on the way back.
        for tree in worktrees {
            tree.path = crate::routes::machine_directory(node, &tree.path)?;
        }
    }
    Ok(())
}

#[cfg(not(target_arch = "wasm32"))]
impl Client {
    fn read_worktrees(&self, query: &Query) -> Result<Vec<WorktreeRow>, crate::routes::Error> {
        let path = crate::routes::route_path("/api/git/worktrees", &[], query)?;
        self.json("GET", &path, None::<Value>)
    }
}

type SessionPage = Result<DirectorySessions, String>;

struct RootPreview {
    server: String,
    page: DirectorySessions,
    roots_only: bool,
    started: ReadMark,
}

fn host_scope(directory: &str) -> bool {
    !directory.starts_with("/spaces/") && !directory.starts_with("/nodes/")
}

async fn read_sidebar_preview(directory: String) -> Result<(), String> {
    let server = with_store(|store| store.server.clone()).ok_or("not connected")?;
    if directory.is_empty() {
        return Err("a project directory is required".into());
    }
    let key = (Resource::Sessions, directory.clone());
    if shared::<SessionsByDirectory>().with_untracked(|state| state.entries.iter().any(|page| page.directory == directory))
        || READS.with_borrow(|reads| reads.pending.contains_key(&key))
    {
        return Ok(());
    }
    let id = begin(key.0, &directory);
    let started = read_mark();
    let roots_only = host_scope(&directory);
    let path = root_page_path(&directory, roots_only, None);
    let response = fetch_root_page(&server, &path, roots_only).await;
    let current = with_store(|store| store.server.base == server.base).unwrap_or(false);
    let publishable = READS.with_borrow_mut(|reads| {
        if reads.pending.get(&key) != Some(&id) {
            return false;
        }
        let valid = current && !reads.dirty_sessions.contains(&key);
        reads.remove(&key);
        valid
    });
    if !publishable {
        return Ok(());
    }
    let page = session_page(&directory, response?)?;
    let (mut active, mut archived) = split_directory_sessions(&directory, page.items.clone(), None);
    reconcile_pages(started, &mut active, &mut archived, None);
    FIRST_ROOT_PAGE.with_borrow_mut(|preview| *preview = Some(RootPreview { server: server.base, page, roots_only, started }));
    let mut state = shared::<SessionsByDirectory>().get_untracked();
    upsert(&mut state.entries, |entry| entry.directory == directory, active);
    publish(state);
    super::session_folders_listed();
    Ok(())
}

async fn load_sidebar_session_pages(directories: Vec<String>, include_archive: bool) -> Result<Vec<String>, String> {
    use tokio::sync::oneshot;

    if directories.iter().any(String::is_empty) {
        return Err("a project directory is required".into());
    }
    if directories.is_empty() {
        return Ok(Vec::new());
    }
    let server = with_store(|store| store.server.clone()).ok_or("not connected")?;
    let mut seen = HashSet::new();
    let requests: Vec<_> = directories.into_iter().filter(|directory| seen.insert(directory.clone())).map(|directory| {
        let id = begin(Resource::Sessions, &directory);
        ((Resource::Sessions, directory), id)
    }).collect();
    // A child created after the index was read is in neither the index nor a page of roots.
    let mut indexed = read_mark();
    let mut index = read_child_index(&server).await.map(std::rc::Rc::new);
    let mut reads = Vec::new();
    for (key, id) in requests {
        let server = server.clone();
        let index = index.clone();
        let preview = include_archive.then(|| FIRST_ROOT_PAGE.with_borrow_mut(|pending| {
            if pending.as_ref().is_some_and(|preview| preview.server == server.base && preview.page.directory == key.1) {
                pending.take()
            } else {
                None
            }
        })).flatten();
        let (send, receive) = oneshot::channel();
        let directory = key.1.clone();
        connection::spawn_shared(async move {
            if let Some(result) = read_pending_root_pages(&server, &(Resource::Sessions, directory), id, index.as_deref(), preview).await {
                let _ = send.send(result);
            }
        });
        reads.push((key, id, receive));
    }

    let mut ready = Vec::new();
    for (key, id, result) in reads {
        let (mut started, page) = result.await.unwrap_or_else(|_| (ReadMark::default(), Err("Session read cancelled".into())));
        started.events = started.events.min(indexed.events);
        ready.push((key, id, started, page));
    }
    // Reads overtaken by a mutation retry before publication, without sending
    // the other directories to the browser once per retry.
    while with_store(|store| store.server.base == server.base).unwrap_or(false) {
        let dirty: Vec<_> = READS.with_borrow_mut(|reads| {
            ready.iter().enumerate().filter_map(|(position, (key, id, _, _))| {
                reads.take_dirty_session_read(key, *id).then_some(position)
            }).collect()
        });
        if dirty.is_empty() {
            break;
        }
        indexed = read_mark();
        index = read_child_index(&server).await.map(std::rc::Rc::new);
        for position in dirty {
            let (key, id, started, page) = &mut ready[position];
            if let Some((revision, answer)) = read_pending_root_pages(&server, key, *id, index.as_deref(), None).await {
                *started = revision;
                started.events = started.events.min(indexed.events);
                *page = answer;
            }
        }
    }
    let mut failed = Vec::new();
    let mut state = shared::<SessionsByDirectory>().get_untracked();
    let mut archive = shared::<ArchivedSessions>().get_untracked();
    let same_server = with_store(|store| store.server.base == server.base).unwrap_or(false);
    for (key, id, started, page) in ready {
        if !same_server {
            finish(key.0, key.1, id);
            continue;
        }
        match READS.with_borrow_mut(|reads| reads.complete_session_read(&key, id)) {
            SessionReadResult::Superseded => continue,
            SessionReadResult::Retry => {
                finish(key.0, key.1.clone(), id);
                failed.push(key.1);
            }
            SessionReadResult::Publish => {
                match page {
                    Ok((mut active_page, mut archive_page)) => {
                        let held = state.entries.iter().find(|entry| entry.directory == key.1);
                        reconcile_pages(started, &mut active_page, &mut archive_page, held);
                        if let Some(index) = index.as_deref()
                            && let Some(previous) = state.entries.iter().find(|entry| entry.directory == key.1)
                        {
                            let current_ids: HashSet<_> = active_page.items.iter().map(|row| row.id.clone()).collect();
                            active_page.items.extend(previous.items.iter().filter(|row| index.active_children.contains(&row.id) && !current_ids.contains(&row.id)).cloned());
                        }
                        upsert(&mut state.entries, |entry| entry.directory == key.1, active_page);
                        if include_archive {
                            upsert(&mut archive.entries, |entry| entry.directory == key.1, archive_page);
                        }
                    }
                    Err(_) => failed.push(key.1),
                }
            }
        }
    }
    if !same_server {
        return Err("Session runtime changed".into());
    }
    batch(|| {
        if let Some(index) = &index {
            publish(CachedChildLinks { server: server.base.clone(), links: index.links.clone() });
        }
        publish(state);
        if include_archive {
            publish(archive);
        }
    });
    super::session_folders_listed();
    Ok(failed)
}

async fn read_pending_root_pages(
    server: &Server,
    key: &(Resource, String),
    id: u64,
    index: Option<&ChildIndex>,
    preview: Option<RootPreview>,
) -> Option<(ReadMark, Result<(DirectorySessions, DirectorySessions), String>)> {
    let slots = startup_slots();
    let _slot = slots.acquire().await.expect("session semaphore is never closed");
    if !with_store(|store| store.server.base == server.base).unwrap_or(false)
        || !READS.with_borrow(|reads| reads.pending.get(key) == Some(&id))
    {
        return None;
    }
    let preview = preview.filter(|preview| preview.roots_only == (index.is_some() && host_scope(&key.1)));
    let started = preview.as_ref().map(|preview| preview.started).unwrap_or_else(read_mark);
    Some((started, fetch_root_pages(server, &key.1, index, preview.map(|preview| preview.page)).await))
}

struct ChildIndex {
    parents: HashSet<String>,
    active_children: HashSet<String>,
    links: HashMap<String, String>,
}

#[derive(Clone, Default, PartialEq)]
struct CachedChildLinks {
    server: String,
    links: HashMap<String, String>,
}

async fn read_child_index(server: &Server) -> Option<ChildIndex> {
    let response = hub_get(server, "/api/openchamber/session-index/children").await.ok()?;
    let children = response.get("children")?.as_object()?;
    let mut parents = HashSet::new();
    let mut active_children = HashSet::new();
    let mut links = HashMap::new();
    for (id, child) in children {
        let parent = child.get("parentID")?.as_str()?.to_owned();
        if !child.get("archived")?.as_bool()? {
            parents.insert(parent.clone());
            active_children.insert(id.clone());
        }
        links.insert(id.clone(), parent);
    }
    Some(ChildIndex { parents, active_children, links })
}

fn root_page_path(directory: &str, roots_only: bool, cursor: Option<&str>) -> String {
    let mut path = format!("/api/session?limit=500&directory={}", super::encode(directory));
    if roots_only {
        path.push_str("&parentID=null");
    }
    if let Some(cursor) = cursor {
        path.push_str("&cursor=");
        path.push_str(&super::encode(cursor));
    }
    path
}

async fn fetch_root_pages(
    server: &Server,
    directory: &str,
    index: Option<&ChildIndex>,
    first: Option<DirectorySessions>,
) -> Result<(DirectorySessions, DirectorySessions), String> {
    let mut items = Vec::new();
    let mut seen_cursors = HashSet::new();
    let mut seen_ids = HashSet::new();
    let mut cursor: Option<String> = None;
    let roots = index.filter(|_| host_scope(directory));
    let mut first = first;
    loop {
        let page = if let Some(page) = first.take() {
            page
        } else {
            let path = root_page_path(directory, roots.is_some(), cursor.as_deref());
            let response = fetch_root_page(server, &path, roots.is_some()).await?;
            session_page(directory, response)?
        };
        items.extend(page.items.into_iter().filter(|row| {
            !roots.is_some_and(|index| index.links.contains_key(&row.id)) && seen_ids.insert(row.id.clone())
        }));
        let Some(next) = page.cursor else { break };
        if !seen_cursors.insert(next.clone()) {
            return Err("Session list cursor repeated".into());
        }
        cursor = Some(next);
    }
    Ok(split_directory_sessions(directory, items, roots.map(|index| &index.parents)))
}

async fn fetch_root_page(server: &Server, path: &str, roots_only: bool) -> Result<Value, String> {
    #[cfg(target_arch = "wasm32")]
    if roots_only {
        return super::page_fetch::json_with_headers(server, "GET", path, None, std::time::Duration::from_secs(30),
            &[("x-openchamber-roots-only".into(), "1".into())]).await;
    }
    #[cfg(not(target_arch = "wasm32"))]
    let _ = roots_only;
    hub_get(server, path).await
}

fn split_directory_sessions(
    directory: &str,
    mut items: Vec<SessionRow>,
    parents: Option<&HashSet<String>>,
) -> (DirectorySessions, DirectorySessions) {
    let listed_parents = items.iter().filter(|row| row.archived.is_none()).filter_map(|row| row.parent_id.clone()).collect::<HashSet<_>>();
    for row in &mut items {
        row.has_children = listed_parents.contains(&row.id) || parents.is_some_and(|ids| ids.contains(&row.id));
    }
    let (active, archived) = items.into_iter().partition(|row| row.archived.is_none());
    (
        DirectorySessions { directory: directory.to_owned(), items: active, cursor: None },
        DirectorySessions { directory: directory.to_owned(), items: archived, cursor: None },
    )
}

fn listed_row(session: &Value) -> SessionRow {
    SessionRow {
        fork: session.get("fork").filter(|fork| fork.is_object()).map(Value::to_string),
        ..session_row(&model::parse_session(session))
    }
}

fn session_page(directory: &str, response: Value) -> SessionPage {
    let Some(sessions) = response.get("data").unwrap_or(&response).as_array() else {
        return Err("session page has no data array".into());
    };
    let items = sessions.iter().map(listed_row).collect();
    let cursor = response["cursor"]["next"].as_str().map(str::to_owned);
    Ok(DirectorySessions { directory: directory.to_owned(), items, cursor })
}

pub(super) fn invalidate_session_read(directory: &str) -> bool {
    FIRST_ROOT_PAGE.with_borrow_mut(|preview| {
        if preview.as_ref().is_some_and(|preview| preview.page.directory == directory) {
            preview.take();
        }
    });
    READS.with_borrow_mut(|reads| reads.invalidate_session_read(directory))
}

#[cfg(target_arch = "wasm32")]
pub(super) fn invalidate_pending_session_reads() {
    FIRST_ROOT_PAGE.with_borrow_mut(|preview| { preview.take(); });
    READS.with_borrow_mut(Reads::invalidate_pending_session_reads);
}

pub(super) fn loaded_session_directory(session: &str) -> Option<String> {
    let find = |entries: &[DirectorySessions]| {
        entries.iter().find_map(|entry| {
            let row = entry.items.iter().find(|row| row.id == session)?;
            Some(if row.directory.is_empty() { entry.directory.clone() } else { row.directory.clone() })
        })
    };
    shared::<SessionsByDirectory>().with_untracked(|state| find(&state.entries))
        .or_else(|| shared::<ArchivedSessions>().with_untracked(|state| find(&state.entries)))
}

pub(super) fn session_directory_changed(directory: String) {
    if invalidate_session_read(&directory) {
        return;
    }
    let loaded = shared::<SessionsByDirectory>().with_untracked(|state| state.entries.iter().any(|entry| entry.directory == directory))
        || shared::<ArchivedSessions>().with_untracked(|state| state.entries.iter().any(|entry| entry.directory == directory));
    if loaded {
        connection::spawn_shared(async move { let _ = Workspace::refresh_sessions(directory).await; });
    }
}

/// What one drain of the event stream changes in the session lists: written once, since every
/// write converts the whole list for TSX.
#[derive(Default)]
pub(super) struct SessionEvents {
    changes: Vec<SessionEvent>,
    notices: Vec<SessionEventNotice>,
    files: Vec<SessionEventNotice>,
    catalogs: Vec<SessionEventNotice>,
    background: Vec<SessionEventNotice>,
    /// Every event of a followed session, by its id.
    followed: Vec<(String, SessionEventNotice)>,
}

impl SessionEvents {
    pub fn take(&mut self, ty: &str, data: &Value) {
        if file_event(ty) {
            self.files.push(SessionEventNotice { kind: ty.to_owned(), data: without_output(data).to_string(), parent_id: None });
        }
        if background_event(ty) {
            self.background.push(SessionEventNotice { kind: ty.to_owned(), data: without_output(data).to_string(), parent_id: None });
        }
        if asks_the_user(ty) {
            self.notices.push(notice(ty, data));
        }
        if catalog_event(ty) {
            self.catalogs.push(SessionEventNotice { kind: ty.to_owned(), data: data.to_string(), parent_id: None });
            return;
        }
        if !ty.starts_with("session.") {
            return;
        }
        if let Some(event) = SessionEvent::parse(ty, data, now_ms() as f64) {
            self.changes.push(event);
        }
        if let Some(session) = data["sessionID"].as_str()
            && SESSION_FOLLOWERS.with_borrow(|(_, followers)| followers.iter().any(|(_, _, id, _)| id == session))
        {
            self.followed.push((session.to_owned(), SessionEventNotice { kind: ty.to_owned(), data: data.to_string(), parent_id: None }));
        }
        if shared_session_event(ty) {
            self.notices.push(notice(ty, data));
        }
    }

    pub fn publish(self) {
        // A cost comes with every step and changes no list on its own.
        if self.changes.iter().all(|event| matches!(event.change, Change::Cost(_))) {
            SESSION_EVENTS.with_borrow_mut(|log| self.changes.into_iter().for_each(|mut event| log.record(&mut event)));
        } else {
            let mut sessions = shared::<SessionsByDirectory>().get_untracked();
            let mut archived = shared::<ArchivedSessions>().get_untracked();
            let mut events = Vec::with_capacity(self.changes.len());
            for mut event in self.changes {
                let mut lists = Lists { active: &mut sessions.entries, archived: &mut archived.entries };
                if let Change::Moved { row, .. } = &mut event.change {
                    *row = lists.row(&event.session).cloned().map(Box::new);
                }
                SESSION_EVENTS.with_borrow_mut(|log| log.record(&mut event));
                lists.apply(&event);
                events.push(event);
            }
            batch(|| {
                publish(sessions);
                publish(archived);
                update_session_lists(|rows| events.iter().for_each(|event| apply_to_selected(rows, event)));
            });
            super::session_folders_listed();
        }
        post(&FILE_LISTENERS, &self.files);
        post(&BACKGROUND_LISTENERS, &self.background);
        post(&CATALOG_LISTENERS, &self.catalogs);
        if !self.followed.is_empty() {
            for_listeners(&SESSION_FOLLOWERS, |session, listener| {
                let events: Vec<_> = self.followed.iter().filter(|(id, _)| id == session).map(|(_, event)| event.clone()).collect();
                if !events.is_empty() {
                    listener.post(events);
                }
            });
        }
        tell(&self.notices);
    }
}

fn tell(notices: &[SessionEventNotice]) {
    post(&EVENT_LISTENERS, notices);
}

fn notice(ty: &str, data: &Value) -> SessionEventNotice {
    SessionEventNotice {
        kind: ty.to_owned(),
        data: data.to_string(),
        parent_id: super::form_session(data).and_then(known_parent),
    }
}

pub(super) fn tell_waiting_pages(events: &[ControlEvent]) {
    tell(&events.iter().map(|event| notice(&event.kind, &event.properties)).collect::<Vec<_>>());
}

fn asks_the_user(ty: &str) -> bool {
    matches!(ty, "permission.asked" | "permission.replied" | "form.created" | "form.replied" | "form.cancelled")
}

/// The selected project's own list, which holds only active roots.
fn apply_to_selected(rows: &mut Vec<SessionRow>, event: &SessionEvent) {
    match event.change {
        Change::Deleted | Change::Archived | Change::Moved { .. } => rows.retain(|row| row.id != event.session),
        _ => rows.iter_mut().filter(|row| row.id == event.session).for_each(|row| patch_row(row, event)),
    }
}

/// The events after which files on disk or a session's images may differ, and those that name the tool which ends.
fn file_event(ty: &str) -> bool {
    matches!(
        ty,
        "filesystem.changed" | "session.tool.input.started" | "session.tool.called" | "session.tool.success" | "session.tool.failed"
            | "session.step.ended" | "session.step.failed" | "session.shell.ended"
            | "session.asset.added" | "session.asset.updated" | "session.asset.removed"
    )
}

/// The events that say which commands and image jobs run in the background. A tool's success names the one it left running.
fn background_event(ty: &str) -> bool {
    matches!(
        ty,
        "shell.created" | "shell.exited" | "shell.deleted" | "session.tool.success" | "session.synthetic" | "experimental.job.updated"
    )
}

/// The event without what a tool or command printed, which can be long and says nothing about files.
fn without_output(data: &Value) -> Value {
    let mut data = data.clone();
    if let Some(content) = data.get_mut("content").and_then(Value::as_array_mut) {
        content.clear();
    }
    if let Some(output) = data.pointer_mut("/output/output") {
        *output = Value::String(String::new());
    }
    data
}

fn catalog_event(ty: &str) -> bool {
    matches!(
        ty,
        "location.shutdown" | "mcp.status.changed" | "config.updated" | "agent.updated" | "command.updated" | "skill.updated"
            | "plugin.updated" | "credential.updated" | "credential.switched" | "provider.updated" | "model.updated"
            | "websearch.updated" | "integration.updated" | "installation.update-available"
            | "openchamber:space-progress" | "openchamber:space-task-title.updated" | "openchamber:space-setup"
    )
}

/// The events the shared session stores act on.
fn shared_session_event(ty: &str) -> bool {
    ty.starts_with("session.execution.") || ty.starts_with("session.revert.") || matches!(
        ty,
        "session.created" | "session.deleted" | "session.renamed" | "session.metadata.updated" | "session.moved"
            | "session.agent.selected" | "session.model.selected" | "session.usage.updated" | "session.permissions"
            | "session.viewed" | "session.archived" | "session.unarchived"
    )
}

fn known_parent(session: &str) -> Option<String> {
    shared::<SessionsByDirectory>().with_untracked(|state| {
        state.entries.iter().flat_map(|entry| &entry.items).find(|row| row.id == session).and_then(|row| row.parent_id.clone())
    }).or_else(|| shared::<CachedChildLinks>().with_untracked(|cached| cached.links.get(session).cloned()))
}

/// Records the server's announced metadata (`openchamber:session-metadata`,
/// sent after every stored write) and writes it into every loaded row of
/// those sessions, the selected project's list included. Each value is the session's whole metadata as compact JSON.
pub(super) fn apply_session_metadata(updates: &HashMap<String, String>) {
    if updates.is_empty() {
        return;
    }
    let mut changes = shared::<SessionMetadataChanges>().get_untracked();
    changes.record(updates);
    let patch_rows = |rows: &mut [SessionRow]| {
        for row in rows {
            if let Some(metadata) = updates.get(&row.id) {
                row.metadata = Some(metadata.clone());
            }
        }
    };
    let patch = |entries: &mut Vec<DirectorySessions>| {
        for entry in entries {
            patch_rows(&mut entry.items);
        }
    };
    let mut sessions = shared::<SessionsByDirectory>().get_untracked();
    patch(&mut sessions.entries);
    let mut archived = shared::<ArchivedSessions>().get_untracked();
    patch(&mut archived.entries);
    batch(|| {
        publish(changes);
        publish(sessions);
        publish(archived);
        update_session_lists(|rows| patch_rows(rows));
    });
}

pub(super) fn loaded_directories() -> (BTreeSet<String>, Vec<String>) {
    let mut sessions: BTreeSet<String> = READS.with_borrow(|reads| {
        reads.pending.keys().filter(|(resource, _)| *resource == Resource::Sessions).map(|(_, dir)| dir.clone()).collect()
    });
    shared::<SessionsByDirectory>().with_untracked(|state| sessions.extend(state.entries.iter().map(|entry| entry.directory.clone())));
    shared::<ArchivedSessions>().with_untracked(|state| sessions.extend(state.entries.iter().map(|entry| entry.directory.clone())));
    let mut git: BTreeSet<String> = READS.with_borrow(|reads| {
        reads.pending.keys().filter(|(resource, _)| *resource == Resource::Git).map(|(_, dir)| dir.clone()).collect()
    });
    shared::<GitByDirectory>().with_untracked(|state| git.extend(state.entries.iter().map(|entry| entry.directory.clone())));
    (sessions, git.into_iter().collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Runs `check` where signals work, as they do on the app's engine thread.
    fn in_the_runtime(check: fn()) {
        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
        let mut registry = nsh_core::element::Registry::new();
        registry.setup(check);
        core.set_components(registry);
    }

    #[test]
    fn an_opencode_project_keeps_its_canonical_folder_and_vcs() {
        let listed = serde_json::json!([
            { "id": "p1", "canonical": "/srv/app", "vcs": "git", "sandboxes": [] },
            { "id": "p2", "canonical": "/srv/notes", "sandboxes": [] },
        ]);
        let expected = Some(vec![
            OpencodeProject { id: "p1".into(), worktree: "/srv/app".into(), vcs: Some("git".into()) },
            OpencodeProject { id: "p2".into(), worktree: "/srv/notes".into(), vcs: None },
        ]);
        assert_eq!(opencode_projects_of(&listed), expected);
        assert_eq!(opencode_projects_of(&serde_json::json!({ "data": listed })), expected);
        assert_eq!(opencode_projects_of(&serde_json::json!({ "error": "down" })), None);
    }

    #[test]
    fn requests_to_the_user_reach_the_shared_stores() {
        in_the_runtime(|| {
            let mut events = SessionEvents::default();
            for kind in ["permission.asked", "permission.replied", "form.created", "form.replied", "form.cancelled", "form.updated", "message.updated"] {
                events.take(kind, &serde_json::json!({ "sessionID": "ses_a" }));
            }
            let kinds: Vec<_> = events.notices.iter().map(|notice| notice.kind.as_str()).collect();
            assert_eq!(kinds, ["permission.asked", "permission.replied", "form.created", "form.replied", "form.cancelled"]);
            assert!(events.changes.is_empty());
        });
    }

    #[test]
    fn a_request_names_the_parent_of_its_session() {
        in_the_runtime(|| {
            let child = SessionRow { id: "ses_listed".into(), parent_id: Some("ses_root".into()), ..SessionRow::default() };
            publish(SessionsByDirectory { entries: vec![DirectorySessions { directory: "/project".into(), items: vec![child], cursor: None }] });
            publish(CachedChildLinks { server: String::new(), links: HashMap::from([("ses_indexed".to_owned(), "ses_other".to_owned())]) });
            let mut events = SessionEvents::default();
            events.take("permission.asked", &serde_json::json!({ "sessionID": "ses_listed" }));
            events.take("form.created", &serde_json::json!({ "form": { "sessionID": "ses_indexed" } }));
            events.take("permission.asked", &serde_json::json!({ "sessionID": "ses_root" }));
            let parents: Vec<_> = events.notices.iter().map(|notice| notice.parent_id.as_deref()).collect();
            assert_eq!(parents, [Some("ses_root"), Some("ses_other"), None]);
        });
    }

    #[test]
    fn an_archive_event_before_the_first_page_is_published_retries_the_read() {
        let key = (Resource::Sessions, "/project".into());
        let mut reads = Reads::default();
        reads.pending.insert(key.clone(), 1);
        reads.invalidate_pending_session_reads();
        assert_eq!(reads.complete_session_read(&key, 1), SessionReadResult::Retry);
        assert_eq!(reads.complete_session_read(&key, 1), SessionReadResult::Publish);
    }

    #[test]
    fn a_mixed_root_page_keeps_order_and_marks_indexed_children() {
        let rows = vec![
            SessionRow { id: "new".into(), ..SessionRow::default() },
            SessionRow { id: "archived".into(), archived: Some(42.0), ..SessionRow::default() },
            SessionRow { id: "old".into(), ..SessionRow::default() },
        ];
        let (active, archived) = split_directory_sessions("/root", rows, Some(&HashSet::from(["old".to_owned()])));
        assert_eq!(active.items.iter().map(|row| row.id.as_str()).collect::<Vec<_>>(), ["new", "old"]);
        assert!(active.items[1].has_children);
        assert_eq!(archived.items[0].id, "archived");
        assert_eq!(root_page_path("/work/linked checkout", true, Some("a+b/=")), "/api/session?limit=500&directory=%2Fwork%2Flinked%20checkout&parentID=null&cursor=a%2Bb%2F%3D");
    }

    #[test]
    fn a_file_event_keeps_what_the_tool_touched_and_drops_what_it_printed() {
        let mut events = SessionEvents::default();
        events.take("session.tool.called", &serde_json::json!({ "sessionID": "ses", "id": "call", "input": { "path": "a.ts" } }));
        events.take("session.tool.success", &serde_json::json!({ "sessionID": "ses", "id": "call", "content": [{ "type": "text", "text": "long" }], "metadata": { "files": ["a.ts"] } }));
        events.take("session.shell.ended", &serde_json::json!({ "sessionID": "ses", "shell": { "id": "sh" }, "output": { "output": "long", "cursor": 4 } }));
        events.take("filesystem.changed", &serde_json::json!({ "file": "/work/a.ts" }));
        events.take("session.asset.added", &serde_json::json!({ "sessionID": "ses", "asset": { "id": "a", "type": "image" } }));
        events.take("session.text.delta", &serde_json::json!({ "sessionID": "ses", "delta": "x" }));
        let data: Vec<Value> = events.files.iter().map(|notice| serde_json::from_str(&notice.data).unwrap()).collect();
        assert_eq!(events.files.iter().map(|notice| notice.kind.as_str()).collect::<Vec<_>>(),
            ["session.tool.called", "session.tool.success", "session.shell.ended", "filesystem.changed", "session.asset.added"]);
        assert_eq!(data[0]["input"]["path"], "a.ts");
        assert_eq!((data[1]["content"].as_array().unwrap().len(), &data[1]["metadata"]["files"][0]), (0, &serde_json::json!("a.ts")));
        assert_eq!((data[2]["output"]["output"].as_str(), data[2]["output"]["cursor"].as_u64()), (Some(""), Some(4)));
        assert!(events.notices.is_empty());
    }

    #[test]
    fn space_and_update_events_reach_the_catalog_listeners() {
        let mut events = SessionEvents::default();
        let kinds = ["openchamber:space-progress", "openchamber:space-task-title.updated", "openchamber:space-setup", "installation.update-available"];
        for kind in kinds {
            events.take(kind, &serde_json::json!({ "spaceId": "a1b2c3d4e5f6" }));
        }
        events.take("openchamber:space-stream", &serde_json::json!({ "spaceId": "a1b2c3d4e5f6" }));
        assert_eq!(events.catalogs.iter().map(|notice| notice.kind.as_str()).collect::<Vec<_>>(), kinds);
        assert!(events.catalogs[0].data.contains("a1b2c3d4e5f6"));
    }

    #[test]
    fn background_work_keeps_its_order_and_drops_what_the_tool_printed() {
        let mut events = SessionEvents::default();
        events.take("session.tool.success", &serde_json::json!({ "sessionID": "ses", "content": [{ "type": "text", "text": "long" }], "metadata": { "shellID": "sh", "status": "running" } }));
        for kind in ["shell.created", "session.text.delta", "shell.exited", "shell.deleted", "session.synthetic", "experimental.job.updated"] {
            events.take(kind, &serde_json::json!({ "id": "sh" }));
        }
        assert_eq!(events.background.iter().map(|notice| notice.kind.as_str()).collect::<Vec<_>>(),
            ["session.tool.success", "shell.created", "shell.exited", "shell.deleted", "session.synthetic", "experimental.job.updated"]);
        let first: Value = serde_json::from_str(&events.background[0].data).unwrap();
        assert_eq!((first["content"].as_array().unwrap().len(), first["metadata"]["shellID"].as_str()), (0, Some("sh")));
        assert!(events.notices.is_empty());
    }

    #[test]
    fn a_listed_session_keeps_the_session_it_was_forked_from() {
        let page = session_page("/work", serde_json::json!({ "data": [
            { "id": "plain" },
            { "id": "forked", "fork": { "sessionID": "plain", "boundary": { "type": "through", "messageID": "msg" } } },
        ] })).unwrap();
        assert_eq!((page.items[0].id.as_str(), page.items[0].fork.as_deref()), ("plain", None));
        let fork: Value = serde_json::from_str(page.items[1].fork.as_deref().unwrap()).unwrap();
        assert_eq!((page.items[1].id.as_str(), fork["sessionID"].as_str()), ("forked", Some("plain")));
        assert!(session_page("/work", serde_json::json!({ "error": "down" })).is_err());
    }

    #[test]
    fn creation_during_the_first_read_retries_instead_of_publishing_the_old_page() {
        let mut reads = Reads::default();
        let key = (Resource::Sessions, "/work/linked".to_owned());
        reads.pending.insert(key.clone(), 1);
        assert!(reads.invalidate_session_read(&key.1));
        assert!(!reads.invalidate_session_read("/work/other"));
        assert!(reads.take_dirty_session_read(&key, 1));
        assert!(!reads.take_dirty_session_read(&key, 1));
        assert_eq!(reads.complete_session_read(&key, 1), SessionReadResult::Publish);
        assert!(!reads.invalidate_session_read(&key.1));
    }

    #[test]
    fn queued_reads_refresh_the_index_after_an_invalidation() {
        let mut reads = Reads::default();
        let key = (Resource::Sessions, "/work/linked".to_owned());
        reads.pending.insert(key.clone(), 1);
        reads.pending.insert(key.clone(), 2);
        assert!(reads.invalidate_session_read(&key.1));
        assert_eq!(reads.complete_session_read(&key, 1), SessionReadResult::Superseded);
        assert!(!reads.take_dirty_session_read(&key, 1));
        assert!(reads.take_dirty_session_read(&key, 2));
        assert_eq!(reads.complete_session_read(&key, 2), SessionReadResult::Publish);
    }

    #[test]
    fn no_seventh_directory_can_enter_a_refresh_until_a_slot_is_released() {
        let all = startup_slots();
        let mut slots: Vec<_> = (0..6).map(|_| all.try_acquire().unwrap()).collect();
        assert!(startup_slots().try_acquire().is_err());
        assert!(connection::run_for(9, || startup_slots().try_acquire().is_ok()), "another server's folders do not wait");
        slots.pop();
        assert!(startup_slots().try_acquire().is_ok());
    }

    #[test]
    fn remote_worktrees_keep_the_hub_machine_scope() {
        let mut trees = [WorktreeRow {
            path: "D:\\work\\next".into(),
            branch: "next".into(),
            head: "commit".into(),
            title: None,
        }];
        scope_worktrees("/nodes/0123456789ab/D:/work/main", &mut trees).unwrap();
        assert_eq!(trees[0].path, "/nodes/0123456789ab/D:/work/next");
    }

    #[test]
    fn a_load_that_started_before_a_metadata_change_keeps_the_change() {
        let mut changes = SessionMetadataChanges::default();
        let before = changes.revision;
        changes.record(&HashMap::from([("ses_a".to_owned(), r#"{"work":"open"}"#.to_owned())]));
        changes.record(&HashMap::from([("ses_a".to_owned(), r#"{"work":"done"}"#.to_owned())]));
        let after = changes.revision;
        assert_eq!(changes.items.len(), 1);
        let loaded = || vec![
            SessionRow { id: "ses_a".into(), metadata: Some(r#"{"work":"open"}"#.into()), ..SessionRow::default() },
            SessionRow { id: "ses_b".into(), metadata: Some(r#"{"pinned":true}"#.into()), ..SessionRow::default() },
        ];

        let mut stale = loaded();
        changes.reconcile(&mut stale, before);
        assert_eq!(stale[0].metadata.as_deref(), Some(r#"{"work":"done"}"#));
        assert_eq!(stale[1].metadata.as_deref(), Some(r#"{"pinned":true}"#));

        let mut fresh = loaded();
        changes.reconcile(&mut fresh, after);
        assert_eq!(fresh[0].metadata.as_deref(), Some(r#"{"work":"open"}"#));
    }
}
