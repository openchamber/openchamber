//! What one session event changes in the session lists.
//!
//! React applies every session event to the record it names. The lists here
//! do the same: an event changes the row, moves it between the active and
//! archived lists or between directories, or removes it, with no read.
//!
//! A read that was on its way while an event arrived brings a page from
//! before it. [`Log`] keeps the latest events, and [`Log::reconcile`]
//! repeats on that page those newer than the read.

use std::collections::{HashMap, HashSet, VecDeque};

use serde_json::Value;

use super::SessionRow;
use super::workspace::DirectorySessions;

/// How many events the log keeps for reads on their way.
const LOG_LIMIT: usize = 4096;

#[derive(Clone, Debug, PartialEq)]
pub(super) enum Change {
    Created(Box<SessionRow>),
    Renamed(String),
    Agent(String),
    Model { model: String, variant: Option<String> },
    /// The cost so far. It comes with every step, so it changes no list until the turn ends.
    Cost(f64),
    Viewed(f64),
    /// `row` is the session as it was listed, for a page of its new directory that was read before the move.
    Moved { directory: String, project: Option<String>, row: Option<Box<SessionRow>> },
    Archived,
    Unarchived,
    Started,
    /// `cost` is the last one the turn reported.
    Ended { outcome: &'static str, cost: Option<f64> },
    Deleted,
}

#[derive(Clone, Debug, PartialEq)]
pub(super) struct SessionEvent {
    pub session: String,
    /// The server's time of the event.
    pub at: f64,
    pub change: Change,
}

impl SessionEvent {
    /// `now` stands in for the time of an event that carries none.
    pub fn parse(ty: &str, data: &Value, now: f64) -> Option<Self> {
        let text = |key: &str| data[key].as_str().filter(|text| !text.is_empty()).map(str::to_owned);
        let session = text("sessionID")?;
        let at = data["eventCreated"].as_f64().unwrap_or(now);
        let change = match ty {
            "session.created" => Change::Created(Box::new(created_row(&session, data, at)?)),
            "session.renamed" => Change::Renamed(data["title"].as_str()?.to_owned()),
            "session.agent.selected" => Change::Agent(text("agent")?),
            "session.model.selected" => {
                let (model, variant) = model_of(&data["model"])?;
                Change::Model { model, variant }
            }
            "session.usage.updated" => Change::Cost(data["cost"].as_f64()?),
            "session.viewed" => Change::Viewed(data["idle"].as_f64()?),
            "session.moved" => Change::Moved {
                directory: data.pointer("/location/directory").and_then(Value::as_str).filter(|path| !path.is_empty())?.to_owned(),
                project: text("projectID"),
                row: None,
            },
            "session.archived" => Change::Archived,
            "session.unarchived" => Change::Unarchived,
            "session.execution.started" => Change::Started,
            "session.execution.succeeded" => ended("succeeded"),
            "session.execution.failed" => ended("failed"),
            // A shutdown keeps the turn for the restarted server to resume.
            "session.execution.interrupted" if data["reason"] != "shutdown" => ended("interrupted"),
            "session.deleted" => Change::Deleted,
            _ => return None,
        };
        Some(Self { session, at, change })
    }
}

fn ended(outcome: &'static str) -> Change {
    Change::Ended { outcome, cost: None }
}

fn model_of(model: &Value) -> Option<(String, Option<String>)> {
    let id = model["id"].as_str().or_else(|| model["modelID"].as_str())?;
    let variant = model["variant"].as_str().filter(|variant| !variant.is_empty()).map(str::to_owned);
    Some((format!("{}/{id}", model["providerID"].as_str()?), variant))
}

fn created_row(session: &str, data: &Value, at: f64) -> Option<SessionRow> {
    let directory = ["/location/directory", "/eventLocation/directory"].iter()
        .find_map(|path| data.pointer(path).and_then(Value::as_str).filter(|path| !path.is_empty()))?;
    let (model, variant) = model_of(&data["model"]).map_or((None, None), |(model, variant)| (Some(model), variant));
    Some(SessionRow {
        id: session.to_owned(),
        title: data["title"].as_str().unwrap_or_default().to_owned(),
        updated: at,
        parent_id: data["parentID"].as_str().map(str::to_owned),
        project_id: data["projectID"].as_str().unwrap_or_default().to_owned(),
        directory: directory.to_owned(),
        created: at,
        agent: data["agent"].as_str().filter(|agent| !agent.is_empty()).map(str::to_owned),
        model,
        variant,
        metadata: data.get("metadata").filter(|value| value.is_object()).map(Value::to_string),
        ..SessionRow::default()
    })
}

/// The active and archived lists an event is applied to: everything loaded, or one page just read.
pub(super) struct Lists<'a> {
    pub active: &'a mut Vec<DirectorySessions>,
    pub archived: &'a mut Vec<DirectorySessions>,
}

fn take(lists: &mut [DirectorySessions], session: &str) -> Option<(String, SessionRow)> {
    lists.iter_mut().find_map(|entry| {
        let at = entry.items.iter().position(|row| row.id == session)?;
        Some((entry.directory.clone(), entry.items.remove(at)))
    })
}

/// Adds the row to its directory's list. A directory that was never read
/// gets no list, which would pass for a complete one.
fn put(lists: &mut [DirectorySessions], directory: &str, row: SessionRow) {
    if let Some(entry) = lists.iter_mut().find(|entry| entry.directory == directory)
        && !entry.items.iter().any(|held| held.id == row.id)
    {
        entry.items.insert(0, row);
    }
}

impl Lists<'_> {
    pub fn apply(&mut self, event: &SessionEvent) {
        let SessionEvent { session, at, change } = event;
        match change {
            Change::Created(row) => {
                if let Some(parent) = &row.parent_id {
                    self.patch(parent, |row| row.has_children = true);
                }
                if self.row(session).is_none() {
                    put(self.active, &row.directory, row.as_ref().clone());
                }
            }
            Change::Deleted => {
                take(self.active, session);
                take(self.archived, session);
            }
            Change::Archived => {
                if let Some((directory, mut row)) = take(self.active, session) {
                    row.archived = Some(*at);
                    row.updated = row.updated.max(*at);
                    put(self.archived, &directory, row);
                }
            }
            Change::Unarchived => {
                if let Some((directory, mut row)) = take(self.archived, session) {
                    row.archived = None;
                    row.updated = row.updated.max(*at);
                    put(self.active, &directory, row);
                }
            }
            Change::Moved { directory, project, row } => {
                let taken = take(self.active, session).or_else(|| take(self.archived, session)).map(|(_, row)| row);
                if let Some(mut row) = taken.or_else(|| row.as_deref().cloned()) {
                    row.directory.clone_from(directory);
                    if let Some(project) = project {
                        row.project_id.clone_from(project);
                    }
                    row.updated = row.updated.max(*at);
                    let lists = if row.archived.is_some() { &mut *self.archived } else { &mut *self.active };
                    put(lists, directory, row);
                }
            }
            Change::Cost(_) => {}
            _ => self.patch(session, |row| patch_row(row, event)),
        }
    }

    pub fn row(&self, session: &str) -> Option<&SessionRow> {
        self.active.iter().chain(self.archived.iter()).flat_map(|entry| &entry.items).find(|row| row.id == session)
    }

    fn patch(&mut self, session: &str, mut patch: impl FnMut(&mut SessionRow)) {
        for entry in self.active.iter_mut().chain(self.archived.iter_mut()) {
            for row in entry.items.iter_mut().filter(|row| row.id == session) {
                patch(row);
            }
        }
    }
}

/// The changes that stay within the row.
pub(super) fn patch_row(row: &mut SessionRow, event: &SessionEvent) {
    match &event.change {
        Change::Renamed(title) => row.title.clone_from(title),
        Change::Agent(agent) => row.agent = Some(agent.clone()),
        Change::Model { model, variant } => {
            row.model = Some(model.clone());
            row.variant.clone_from(variant);
        }
        Change::Viewed(viewed) => {
            row.viewed = Some(*viewed);
            return;
        }
        Change::Started => {
            row.busy = true;
            return;
        }
        Change::Ended { outcome, cost } => {
            row.busy = false;
            row.idle = Some(event.at);
            row.outcome = Some((*outcome).to_owned());
            row.cost = cost.unwrap_or(row.cost);
        }
        _ => return,
    }
    row.updated = row.updated.max(event.at);
}

#[derive(Default)]
pub(super) struct Log {
    next: u64,
    events: VecDeque<(u64, SessionEvent)>,
    costs: HashMap<String, f64>,
}

impl Log {
    /// The place in the log where a read that starts now begins.
    pub fn mark(&self) -> u64 {
        self.next
    }

    /// Records the event. The end of a turn takes the cost the turn reported.
    pub fn record(&mut self, event: &mut SessionEvent) {
        match &mut event.change {
            Change::Cost(cost) => {
                self.costs.insert(event.session.clone(), *cost);
                return;
            }
            Change::Ended { cost, .. } => *cost = self.costs.remove(&event.session),
            Change::Deleted => {
                self.costs.remove(&event.session);
            }
            _ => {}
        }
        self.next += 1;
        self.events.push_back((self.next, event.clone()));
        if self.events.len() > LOG_LIMIT {
            self.events.pop_front();
        }
    }

    /// Repeats on one directory's pages the events that came after their read
    /// started. `held` is that directory's active list until now: it keeps a
    /// session created, unarchived or moved in meanwhile, which the page misses.
    pub fn reconcile(&self, mark: u64, active: &mut DirectorySessions, archived: &mut DirectorySessions, held: Option<&DirectorySessions>) {
        let newer: Vec<_> = self.events.iter().filter(|(at, _)| *at > mark).map(|(_, event)| event).collect();
        if newer.is_empty() {
            return;
        }
        let mut pages = (vec![std::mem::replace(active, empty())], vec![std::mem::replace(archived, empty())]);
        for event in &newer {
            Lists { active: &mut pages.0, archived: &mut pages.1 }.apply(event);
        }
        let [next_active, next_archived] = [pages.0.remove(0), pages.1.remove(0)];
        *active = next_active;
        *archived = next_archived;
        let touched: HashSet<&str> = newer.iter().map(|event| event.session.as_str()).collect();
        let listed: HashSet<String> = active.items.iter().map(|row| row.id.clone()).collect();
        active.items.extend(held.into_iter().flat_map(|entry| &entry.items)
            .filter(|row| touched.contains(row.id.as_str()) && !listed.contains(&row.id)).cloned());
    }
}

fn empty() -> DirectorySessions {
    DirectorySessions { directory: String::new(), items: Vec::new(), cursor: None }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn row(id: &str, directory: &str) -> SessionRow {
        SessionRow { id: id.into(), title: id.into(), directory: directory.into(), updated: 10.0, ..SessionRow::default() }
    }

    fn list(directory: &str, ids: &[&str]) -> DirectorySessions {
        DirectorySessions { directory: directory.into(), items: ids.iter().map(|id| row(id, directory)).collect(), cursor: None }
    }

    fn ids(list: &DirectorySessions) -> Vec<&str> {
        list.items.iter().map(|row| row.id.as_str()).collect()
    }

    fn event(ty: &str, id: &str, data: Value) -> SessionEvent {
        let mut data = data;
        data["sessionID"] = id.into();
        data["eventCreated"] = 100.into();
        SessionEvent::parse(ty, &data, 1.0).expect(ty)
    }

    #[test]
    fn a_turn_marks_the_row_busy_and_its_end_keeps_the_time_outcome_and_cost() {
        let mut log = Log::default();
        let (mut active, mut archived) = (vec![list("/a", &["one", "two"])], vec![list("/a", &[])]);
        for (ty, data) in [
            ("session.execution.started", json!({})),
            ("session.usage.updated", json!({ "cost": 2.5 })),
        ] {
            let mut event = event(ty, "two", data);
            log.record(&mut event);
            Lists { active: &mut active, archived: &mut archived }.apply(&event);
        }
        assert!(active[0].items[1].busy);
        assert_eq!(active[0].items[1].cost, 0.0);

        let mut failed = event("session.execution.failed", "two", json!({}));
        log.record(&mut failed);
        Lists { active: &mut active, archived: &mut archived }.apply(&failed);
        let two = &active[0].items[1];
        assert_eq!((two.busy, two.idle, two.outcome.as_deref(), two.cost, two.updated), (false, Some(100.0), Some("failed"), 2.5, 100.0));
        assert_eq!(active[0].items[0], row("one", "/a"));

        let mut earlier = list("/a", &["two"]);
        log.reconcile(0, &mut earlier, &mut list("/a", &[]), None);
        assert_eq!(earlier.items[0].cost, 2.5);
    }

    #[test]
    fn a_shutdown_leaves_the_turn_running() {
        let data = json!({ "sessionID": "one", "reason": "shutdown" });
        assert_eq!(SessionEvent::parse("session.execution.interrupted", &data, 1.0), None);
        let stopped = json!({ "sessionID": "one", "reason": "user" });
        assert_eq!(SessionEvent::parse("session.execution.interrupted", &stopped, 1.0).unwrap().change, ended("interrupted"));
    }

    #[test]
    fn a_session_moves_between_directories_and_lists() {
        let (mut active, mut archived) = (vec![list("/a", &["one"]), list("/b", &["two"])], vec![list("/a", &[]), list("/b", &[])]);
        let mut apply = |event: SessionEvent| Lists { active: &mut active, archived: &mut archived }.apply(&event);
        apply(event("session.moved", "one", json!({ "location": { "directory": "/b" }, "projectID": "pb" })));
        apply(event("session.archived", "two", json!({})));
        assert_eq!((ids(&active[0]), ids(&active[1]), ids(&archived[1])), (vec![], vec!["one"], vec!["two"]));
        assert_eq!((active[1].items[0].directory.as_str(), active[1].items[0].project_id.as_str()), ("/b", "pb"));

        let mut apply = |event: SessionEvent| Lists { active: &mut active, archived: &mut archived }.apply(&event);
        apply(event("session.unarchived", "two", json!({})));
        apply(event("session.moved", "one", json!({ "location": { "directory": "/never-read" } })));
        assert_eq!((ids(&active[1]), ids(&archived[1]), active.len()), (vec!["two"], vec![], 2));
    }

    #[test]
    fn a_created_child_gives_its_parent_children() {
        let (mut active, mut archived) = (vec![list("/a", &["one"])], Vec::new());
        let child = event("session.created", "child", json!({ "title": "Child", "parentID": "one", "location": { "directory": "/a" } }));
        Lists { active: &mut active, archived: &mut archived }.apply(&child);
        Lists { active: &mut active, archived: &mut archived }.apply(&child);
        assert_eq!(ids(&active[0]), ["child", "one"]);
        assert!(active[0].items[1].has_children);
    }

    #[test]
    fn a_page_read_before_the_events_is_brought_up_to_them() {
        let mut log = Log::default();
        log.record(&mut event("session.renamed", "one", json!({ "title": "Before the read" })));
        let mark = log.mark();
        for mut event in [
            event("session.renamed", "one", json!({ "title": "New" })),
            event("session.deleted", "two", json!({})),
            event("session.archived", "three", json!({})),
            event("session.execution.started", "four", json!({})),
            event("session.moved", "five", json!({ "location": { "directory": "/a" } })),
        ] {
            log.record(&mut event);
        }
        let (mut active, mut archived) = (list("/a", &["one", "two", "three", "four"]), list("/a", &[]));
        log.reconcile(mark, &mut active, &mut archived, Some(&list("/a", &["one", "four", "five", "gone"])));
        assert_eq!(ids(&active), ["one", "four", "five"]);
        assert_eq!(ids(&archived), ["three"]);
        assert_eq!((active.items[0].title.as_str(), active.items[1].busy), ("New", true));

        // Moved here from another list while this directory's first page was read.
        let mut moved = event("session.moved", "six", json!({ "location": { "directory": "/a" } }));
        if let Change::Moved { row: listed, .. } = &mut moved.change {
            *listed = Some(Box::new(SessionRow { archived: Some(5.0), ..row("six", "/b") }));
        }
        log.record(&mut moved);
        let (mut first, mut first_archived) = (list("/a", &[]), list("/a", &[]));
        log.reconcile(mark, &mut first, &mut first_archived, None);
        assert_eq!((ids(&first_archived), first_archived.items[0].directory.as_str()), (vec!["six"], "/a"));

        let mut later = list("/a", &["one"]);
        log.reconcile(log.mark(), &mut later, &mut list("/a", &[]), None);
        assert_eq!(later.items[0].title, "one");
    }
}
