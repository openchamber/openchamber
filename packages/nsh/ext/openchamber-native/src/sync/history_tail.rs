//! The coverage of a refreshed tail is independent of its rendered messages.

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use super::{KitTranscript, Message, OLDER_PAGE_SIZE, Server, TAIL_PAGE_SIZE, history_path, model, older_cursor, page_path};
use super::history_page::{PageError, read_page_retrying};
use opencode_kit::model::{Part, ToolPart, ToolStatus};

const TURN_GOAL: usize = 10;
const MAX_REFRESH_RECORDS: usize = if cfg!(any(target_os = "ios", target_os = "android")) { 200 } else { 300 };

#[derive(Clone, Default)]
pub(super) enum Coverage {
    #[default]
    Fresh,
    // Only the last known pre-gap record certifies a join after missing events.
    Gap(Option<String>),
}

impl Coverage {
    pub(super) fn is_stale(&self) -> bool {
        matches!(self, Self::Gap(_))
    }

    pub(super) fn mark_gap(&mut self, transcript: &KitTranscript, gapped: &mut Option<HashSet<String>>) {
        if !self.is_stale() {
            *self = Self::Gap(transcript.messages.iter().rev()
                .find(|message| !matches!(message, Message::Notice(_)))
                .map(|message| message.id().to_owned()));
        }
        gapped.get_or_insert_with(HashSet::new).extend(transcript.open_steps());
    }
}

pub(super) fn needs_read(ready: bool, coverage: &Coverage) -> bool {
    !ready || coverage.is_stale()
}

/// The calls of the steps still open, each under its message.
fn open_calls(transcript: &KitTranscript) -> impl Iterator<Item = (&str, &ToolPart)> {
    transcript.messages.iter()
        .filter_map(|message| match message {
            Message::Assistant(step) if step.completed.is_none() => Some(step),
            _ => None,
        })
        .flat_map(|step| step.parts.iter().filter_map(|part| match part {
            Part::Tool(tool) => Some((step.id.as_str(), &**tool)),
            _ => None,
        }))
}

fn stage(status: &ToolStatus) -> u8 {
    match status {
        ToolStatus::Pending => 0,
        ToolStatus::Running => 1,
        ToolStatus::Completed | ToolStatus::Error => 2,
    }
}

/// A page is a copy from before the events that arrived while it was on its way. A call that went on
/// meanwhile keeps its local copy, unless the page has it further along.
fn keep_newer_calls(transcript: &mut KitTranscript, newer: Vec<(String, ToolPart)>) {
    for (step, call) in newer {
        let Some(Message::Assistant(step)) = transcript.messages.iter_mut().find(|message| message.id() == step) else { continue };
        step.parts.update_each(|_, part| match part {
            Part::Tool(tool) if tool.id == call.id && stage(&tool.status) <= stage(&call.status) => {
                **tool = call.clone();
                true
            }
            _ => false,
        });
    }
}

pub(super) struct ReadPlan {
    covered: bool,
    calls: HashMap<String, (ToolStatus, Value)>,
    held: HashSet<String>,
    // None means ordinary refresh: any delivered held record can join.
    gap: Option<Option<String>>,
    pub(super) stream: u64,
}

impl ReadPlan {
    pub(super) fn new(transcript: &KitTranscript, covered: bool, coverage: &Coverage, stream: u64) -> Self {
        let held = transcript.messages.iter().map(|message| message.id().to_owned()).collect();
        let gap = match coverage {
            Coverage::Fresh => None,
            Coverage::Gap(anchor) => Some(anchor.clone()),
        };
        let calls = open_calls(transcript)
            .map(|(_, call)| (call.id.to_string(), (call.status.clone(), call.payload.metadata())))
            .collect();
        Self { covered, calls, held, gap, stream }
    }

    fn joins(&self, messages: &[Message], discarded: &HashSet<String>) -> bool {
        messages.iter().any(|message| {
            let id = message.id();
            !matches!(message, Message::Notice(_)) && !discarded.contains(id) && match &self.gap {
                None => self.held.contains(id),
                Some(anchor) => anchor.as_deref() == Some(id),
            }
        })
    }

    pub(super) fn commit(
        self,
        transcript: &mut KitTranscript,
        gapped: &mut Option<HashSet<String>>,
        discarded: &HashSet<String>,
        window: Window,
    ) -> (CursorUpdate, HashSet<String>) {
        let newer: Vec<_> = open_calls(transcript)
            .filter(|(_, call)| self.calls.get(&*call.id)
                .is_none_or(|(status, metadata)| *status != call.status || *metadata != call.payload.metadata()))
            .map(|(step, call)| (step.to_owned(), call.clone()))
            .collect();
        let keep_prefix = self.covered && self.joins(&window.messages, discarded);
        let cursor = if keep_prefix && window.cursor.is_some() { CursorUpdate::Keep } else { CursorUpdate::Replace(window.cursor) };
        let mut seen = HashSet::new();
        let messages: Vec<_> = window.messages.into_iter()
            .filter(|message| !discarded.contains(message.id()) && seen.insert(message.id().to_owned()))
            .collect();
        let order = (!keep_prefix).then(|| messages.iter().enumerate()
            .map(|(index, message)| (message.id().to_owned(), index)).collect::<HashMap<_, _>>());
        let mut dropped_users = HashSet::new();
        let live_suffix = if self.covered && !keep_prefix {
            let live_start = transcript.messages.iter().rposition(|message| self.held.contains(message.id()))
                .map_or(if self.held.is_empty() { 0 } else { transcript.messages.len() }, |last| last + 1);
            // Keep newer local copies of records the page actually returned.
            // A concurrent older fetch can prepend, so only carry live arrivals
            // after the held window. The new cursor is the sole route to old history.
            let returned: HashSet<&str> = messages.iter().map(Message::id).collect();
            let mut live_suffix = Vec::new();
            let mut copies = HashMap::new();
            for (index, message) in std::mem::take(&mut transcript.messages).into_iter().enumerate() {
                if returned.contains(message.id()) {
                    copies.insert(message.id().to_owned(), message);
                } else if index >= live_start && !discarded.contains(message.id()) {
                    live_suffix.push(message);
                } else if let Message::User { id, .. } = message {
                    dropped_users.insert(id);
                }
            }
            transcript.messages = messages.iter().filter_map(|message| copies.remove(message.id())).collect();
            live_suffix
        } else {
            Vec::new()
        };
        match gapped.as_mut() {
            Some(steps) => {
                transcript.merge_caught(messages, steps);
                if self.covered && !keep_prefix {
                    let retained: HashSet<&str> = transcript.messages.iter().chain(&live_suffix).map(Message::id).collect();
                    steps.retain(|step| retained.contains(step.as_str()));
                }
                if steps.is_empty() {
                    *gapped = None;
                }
            }
            None => transcript.merge(messages),
        }
        if let Some(order) = order {
            // Kit preserves fresher local copies, but insertion by lexical ID can
            // cross a rollover. The server page determines the replacement order.
            transcript.messages.sort_by_key(|message| order.get(message.id()).copied().unwrap_or(usize::MAX));
        }
        transcript.messages.extend(live_suffix);
        keep_newer_calls(transcript, newer);
        (cursor, dropped_users)
    }
}

pub(super) enum CursorUpdate {
    Keep,
    Replace(Option<String>),
}

pub(super) struct Window {
    pub(super) messages: Vec<Message>,
    pub(super) cursor: Option<String>,
    records: usize,
}

impl Window {
    pub(super) fn from_tail(page: model::WireMessagePage) -> Self {
        let cursor = older_cursor(&page, TAIL_PAGE_SIZE);
        let records = page.stubs.len();
        Self { messages: page.messages, cursor, records }
    }

    fn continuation(&self, plan: &ReadPlan) -> Option<(String, usize)> {
        if (plan.covered && plan.joins(&self.messages, &HashSet::new()))
            || self.messages.iter().filter(|m| matches!(m, Message::User { .. })).count() >= TURN_GOAL
        {
            return None;
        }
        let remaining = MAX_REFRESH_RECORDS.saturating_sub(self.records);
        self.cursor.clone().filter(|_| remaining != 0).map(|cursor| (cursor, remaining.min(OLDER_PAGE_SIZE)))
    }
}

pub(super) async fn read_window(
    server: Server,
    session: &str,
    plan: &ReadPlan,
    is_current: impl Fn() -> bool,
) -> Result<Window, PageError> {
    let mut window = Window::from_tail(read_page_retrying(&server, &history_path(session, None), &is_current).await?);
    let mut visited = HashSet::new();
    while is_current() {
        let Some((before, limit)) = window.continuation(plan) else { break };
        if !visited.insert(before.clone()) {
            return Err("Session history pagination made no progress".into());
        }
        let mut older = read_page_retrying(&server, &page_path(session, limit, &before), &is_current).await?;
        let cursor = older_cursor(&older, limit);
        if cursor.as_ref().is_some_and(|cursor| visited.contains(cursor)) {
            return Err("Session history pagination made no progress".into());
        }
        window.cursor = cursor;
        window.records += older.stubs.len();
        older.messages.append(&mut window.messages);
        window.messages = older.messages;
    }
    Ok(window)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn user(id: &str) -> Message {
        Message::User { id: id.into(), text: String::new() }
    }

    #[test]
    fn a_gap_requires_the_pre_gap_anchor_not_an_arbitrary_shared_record() {
        let mut transcript = KitTranscript { messages: vec![user("older"), user("anchor")], ..KitTranscript::default() };
        let mut coverage = Coverage::Fresh;
        let mut gapped = None;
        coverage.mark_gap(&transcript, &mut gapped);
        transcript.messages.push(user("replayed"));
        coverage.mark_gap(&transcript, &mut gapped);
        let plan = ReadPlan::new(&transcript, true, &coverage, 0);
        let mut window = Window { messages: vec![user("replayed"), user("fresh")], cursor: Some("extend".into()), records: 80 };
        assert_eq!(window.continuation(&plan), Some(("extend".into(), OLDER_PAGE_SIZE)));
        window.messages.insert(0, user("anchor"));
        assert!(window.continuation(&plan).is_none());
        assert!(matches!(plan.commit(&mut transcript, &mut gapped, &HashSet::new(), window).0, CursorUpdate::Keep));
        assert_eq!(transcript.messages.iter().map(Message::id).collect::<Vec<_>>(), ["older", "anchor", "replayed", "fresh"]);
    }

    #[test]
    fn when_the_refresh_budget_is_exhausted_the_old_window_is_replaced() {
        let mut transcript = KitTranscript { messages: vec![user("old")], ..KitTranscript::default() };
        let plan = ReadPlan::new(&transcript, true, &Coverage::Fresh, 0);
        let messages = (0..MAX_REFRESH_RECORDS).map(|index| user(&format!("new_{index}"))).collect();
        let window = Window { messages, cursor: Some("fresh-boundary".into()), records: MAX_REFRESH_RECORDS };
        assert!(window.continuation(&plan).is_none());
        assert!(matches!(plan.commit(&mut transcript, &mut None, &HashSet::new(), window).0, CursorUpdate::Replace(Some(cursor)) if cursor == "fresh-boundary"));
        assert_eq!(transcript.messages.len(), MAX_REFRESH_RECORDS);
        assert_eq!(transcript.messages[0].id(), "new_0");
    }

    fn metadata(calls: &serde_json::Value) -> serde_json::Value {
        json!({ "toolCalls": [calls] })
    }

    fn page(status: &str, calls: &serde_json::Value) -> Window {
        let step = json!({"id": "a", "type": "assistant", "agent": "build", "time": {"created": 1},
            "content": [{"type": "tool", "id": "script", "name": "execute", "time": {"created": 1},
                "state": {"status": status, "input": {}, "content": [], "metadata": metadata(calls)}}]});
        Window { messages: vec![model::parse_message(&step).unwrap()], cursor: None, records: 1 }
    }

    fn read_during(event: &str, live: &serde_json::Value, answer: Window) -> (ToolStatus, serde_json::Value) {
        let bare = json!({"tool": "openchamber_secret", "status": "running"});
        let mut transcript = KitTranscript { session: "s".into(), messages: page("running", &bare).messages, ..KitTranscript::default() };
        let plan = ReadPlan::new(&transcript, true, &Coverage::Fresh, 0);
        transcript.apply_from(event, &json!({"sessionID": "s", "assistantMessageID": "a", "id": "script",
            "eventCreated": 2, "content": [], "metadata": metadata(live)}), 2);
        plan.commit(&mut transcript, &mut None, &HashSet::new(), answer);
        let (_, call) = open_calls(&transcript).next().unwrap();
        (call.status.clone(), call.payload.metadata()["toolCalls"][0].clone())
    }

    #[test]
    fn an_older_page_never_takes_back_what_a_call_reported_while_it_was_read() {
        let bare = json!({"tool": "openchamber_secret", "status": "running"});
        let named = json!({"tool": "openchamber_secret", "status": "running", "metadata": {"openchamberCallID": "call"}});
        assert_eq!(read_during("session.tool.progress", &named, page("running", &bare)), (ToolStatus::Running, named.clone()));
        assert_eq!(read_during("session.tool.success", &named, page("running", &bare)), (ToolStatus::Completed, named.clone()));
        let done = json!({"tool": "openchamber_secret", "status": "completed"});
        assert_eq!(read_during("session.tool.progress", &named, page("completed", &done)), (ToolStatus::Completed, done));
    }
}
