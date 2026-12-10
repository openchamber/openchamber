use std::cell::RefCell;
use std::collections::HashMap;

use nsh_core::prelude::*;
use opencode_kit::model;
use serde_json::Value;

use crate::routes::{Client, Query};

use super::{SessionRow, off_thread, session_row, with_store};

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
        off_thread(move || server.get_bytes(&path)
            .map(|bytes| opencode_kit::client::data_url(&image.mime, &bytes))
            .map_err(|error| error.to_string())).await?
    }
    /// Invalidation, never terminal output or a persisted activity estimate.
    pub fn terminal_revision(_cx: &mut ModuleCx) -> Signal<TerminalRevision> { global() }

    /// The terminal authority for this hub; parsed by the shared terminal list reader.
    pub async fn terminal_sessions() -> Result<String, String> {
        let server = with_store(|store| store.server.clone()).ok_or("not connected")?;
        off_thread(move || {
            let mut query = Query::default();
            query.push("cwd", "");
            Client::from_hub(server).get_terminal_sessions(&query)
                .map(|response| response.to_string()).map_err(|error| error.to_string())
        }).await?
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
        let answer = off_thread(move || -> Result<SettingsDocument, String> {
            let response = server.get("/api/config/settings").map_err(|err| err.to_string())?;
            serde_json::from_value(response).map_err(|err| err.to_string())
        }).await.and_then(|result| result);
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
        let answer = off_thread(move || -> Result<(Vec<SessionRow>, Option<String>), String> {
            let response = server.get(&path).map_err(|err| err.to_string())?;
            let data = response.get("data").unwrap_or(&response);
            if !data.is_array() {
                return Err("session page has no data array".into());
            }
            let rows = model::parse_sessions(&response).iter().map(session_row).collect();
            let cursor = response["cursor"]["next"].as_str().map(str::to_owned);
            Ok((rows, cursor))
        }).await.and_then(|result| result);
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
        let mut query = Query::default();
        query.push("directory", directory.as_str());
        let scope = directory.clone();
        let answer = off_thread(move || -> Result<_, String> {
            let client = Client::from_hub(server);
            let status = client.get_git_status(&query).map_err(|err| err.to_string())?;
            let mut worktrees = client.read_worktrees(&query).map_err(|err| err.to_string())?;
            scope_worktrees(&scope, &mut worktrees).map_err(|err| err.to_string())?;
            Ok((status.current, status.is_clean, worktrees))
        }).await.and_then(|result| result);
        if finish(Resource::Git, directory.clone(), id) {
            let (branch, clean, worktrees) = answer?;
            let mut state = global::<GitByDirectory>().get_untracked();
            upsert(&mut state.entries, |item| item.directory == directory, DirectoryGit {
                directory: directory.clone(), branch, clean, worktrees,
            });
            publish(state);
        }
        Ok(())
    }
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
    let git = global::<GitByDirectory>().with_untracked(|state| {
        state.entries.iter().map(|entry| entry.directory.clone()).collect()
    });
    (sessions, git)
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
