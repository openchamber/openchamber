use std::cell::RefCell;
use std::collections::HashMap;

use nsh_core::prelude::*;
use opencode_kit::client::Server;
use opencode_kit::model;
use serde_json::Value;

use crate::routes::Query;
#[cfg(not(target_arch = "wasm32"))]
use crate::routes::Client;

#[cfg(not(target_arch = "wasm32"))]
use super::off_thread;
use super::{SessionRow, hub_get, session_row, with_store};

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
    /// Sessions on the first page, newest first.
    pub items: Vec<SessionRow>,
    /// Cursor if more sessions are available.
    pub cursor: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct SessionsByDirectory {
    /// One entry for each directory with a successful load.
    pub entries: Vec<DirectorySessions>,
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
}

#[derive(Copy, Clone, Hash, PartialEq, Eq)]
enum Resource {
    Settings,
    Sessions,
    Git,
}

thread_local! {
    static READS: RefCell<Reads> = RefCell::default();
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
        reads.pending.remove(&key);
        true
    })
}

fn publish<T: Default + PartialEq + 'static>(value: T) {
    let state = global::<T>();
    if state.with_untracked(|current| *current != value) {
        state.set(value);
    }
}

fn upsert<T: PartialEq>(entries: &mut Vec<T>, same_key: impl Fn(&T) -> bool, next: T) {
    if let Some(item) = entries.iter_mut().find(|item| same_key(item)) {
        *item = next;
    } else {
        entries.push(next);
    }
}

/// Project and directory snapshots read by the screens on demand.
#[module]
pub struct Workspace;

pub(super) fn invalidate_terminals() {
    global::<TerminalRevision>().update(|state| state.revision += 1);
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
        let image = global::<Projects>().with_untracked(|projects| {
            projects.items.iter().find(|project| project.id == id)?.icon_image.clone()
        }).ok_or("no project image")?;
        let server = with_store(|store| store.server.clone()).ok_or("not connected")?;
        let path = format!("/api/projects/{}/icon?v={}&theme={}&iconColor={}",
            super::encode(&id), image.updated_at, super::encode(&theme), super::encode(&color));
        let bytes = read_project_image(server, path).await?;
        Ok(opencode_kit::client::data_url(&image.mime, &bytes))
    }
    /// Invalidation, never terminal output or a persisted activity estimate.
    pub fn terminal_revision(_cx: &mut ModuleCx) -> Signal<TerminalRevision> { global() }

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
        global()
    }

    /// Screen settings, without connection credentials or provider secrets.
    pub fn settings(_cx: &mut ModuleCx) -> Signal<WorkspaceSettings> {
        global()
    }

    /// Session pages loaded for each directory.
    pub fn sessions(_cx: &mut ModuleCx) -> Signal<SessionsByDirectory> {
        global()
    }

    /// Git status and worktrees loaded for each directory.
    pub fn git(_cx: &mut ModuleCx) -> Signal<GitByDirectory> {
        global()
    }

    /// Refreshes screen settings and the project catalogue from the same snapshot.
    pub async fn load_settings() -> Result<(), String> {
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
    }

    /// Reads the newest root sessions in a directory. For a machine, supply
    /// the hub's `/nodes/<id>/...` directory key.
    pub async fn load_sessions(directory: String) -> Result<(), String> {
        if directory.is_empty() {
            return Err("a project directory is required".into());
        }
        let server = with_store(|store| store.server.clone()).ok_or("not connected")?;
        let id = begin(Resource::Sessions, &directory);
        let path = format!("/api/session?parentID=null&order=desc&limit=100&directory={}", super::encode(&directory));
        let answer = hub_get(&server, &path).await.and_then(|response| -> Result<(Vec<SessionRow>, Option<String>), String> {
            let data = response.get("data").unwrap_or(&response);
            if !data.is_array() {
                return Err("session page has no data array".into());
            }
            let rows = model::parse_sessions(&response).iter().map(session_row).collect();
            let cursor = response["cursor"]["next"].as_str().map(str::to_owned);
            Ok((rows, cursor))
        });
        if finish(Resource::Sessions, directory.clone(), id) {
            let (items, cursor) = answer?;
            let mut state = global::<SessionsByDirectory>().get_untracked();
            upsert(&mut state.entries, |item| item.directory == directory, DirectorySessions {
                directory: directory.clone(), items, cursor,
            });
            publish(state);
        }
        Ok(())
    }

    /// Reads Git status and worktrees for one directory through the hub.
    pub async fn load_git(directory: String) -> Result<(), String> {
        if directory.is_empty() {
            return Err("a project directory is required".into());
        }
        let server = with_store(|store| store.server.clone()).ok_or("not connected")?;
        let id = begin(Resource::Git, &directory);
        let answer = fetch_workspace_git(server, &directory).await;
        if finish(Resource::Git, directory.clone(), id) {
            let (status, mut worktrees) = answer?;
            scope_worktrees(&directory, &mut worktrees).map_err(|err| err.to_string())?;
            let mut state = global::<GitByDirectory>().get_untracked();
            upsert(&mut state.entries, |item| item.directory == directory, DirectoryGit {
                directory: directory.clone(), branch: status.current, clean: status.is_clean, worktrees,
            });
            publish(state);
        }
        Ok(())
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

#[cfg(not(target_arch = "wasm32"))]
pub(super) fn loaded_directories() -> (Vec<String>, Vec<String>) {
    let sessions = global::<SessionsByDirectory>().with_untracked(|state| {
        state.entries.iter().map(|entry| entry.directory.clone()).collect()
    });
    let mut git: std::collections::BTreeSet<String> = READS.with_borrow(|reads| {
        reads.pending.keys().filter(|(resource, _)| *resource == Resource::Git).map(|(_, dir)| dir.clone()).collect()
    });
    global::<GitByDirectory>().with_untracked(|state| git.extend(state.entries.iter().map(|entry| entry.directory.clone())));
    (sessions, git.into_iter().collect())
}

#[cfg(test)]
mod tests {
    use super::*;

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
}
