//! The open session's prompts and notices the server holds and has not delivered: its
//! inbox, read when the session opens and kept current by `session.inbox.*`.

use nsh_core::prelude::*;
use opencode_kit::model::{Delivery, parse_inbox_item, sent_by_schedule};
use serde_json::Value;

use super::{encode, folder_route, hub_get, with_store};
use crate::app_window::window_global;

/// A file sent with a waiting prompt.
#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct InboxFile {
    pub name: String,
    pub mime: String,
}

/// A prompt of the inbox.
#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct InboxPrompt {
    /// The id its user message has.
    pub id: String,
    pub text: String,
    /// When the server took it (ms since the epoch).
    pub created: f64,
    /// It joins the running turn (`steer`) instead of waiting for its end.
    pub steer: bool,
    /// The server gave it to the agent; its message is on its way.
    pub delivered: bool,
    pub files: Vec<InboxFile>,
    /// A notice rather than a prompt: the server's `text`, `description` and `metadata`, as JSON.
    pub notice: Option<String>,
    /// A schedule sent it.
    pub scheduled: bool,
}

#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct InboxPrompts {
    pub session: String,
    pub items: Vec<InboxPrompt>,
}

/// The id and the item of a listed row or of an `enqueued` event.
fn id_and_item(row: &Value) -> (&Value, &Value) {
    if row["item"].is_object() { (&row["inboxID"], &row["item"]) } else { (&row["id"], row) }
}

fn notice(row: &Value, created: f64) -> Option<InboxPrompt> {
    let (id, item) = id_and_item(row);
    if item["type"] != "synthetic" {
        return None;
    }
    let payload = &item["payload"];
    let record = serde_json::json!({ "text": payload["text"], "description": payload["description"], "metadata": payload["metadata"] });
    Some(InboxPrompt {
        id: id.as_str()?.to_owned(),
        created,
        steer: item["delivery"] == "steer",
        notice: Some(record.to_string()),
        ..InboxPrompt::default()
    })
}

fn prompt(item: &Value, created: f64) -> Option<InboxPrompt> {
    if let Some(notice) = notice(item, created) {
        return Some(notice);
    }
    let parsed = parse_inbox_item(item)?;
    Some(InboxPrompt {
        id: parsed.id,
        text: parsed.text,
        created,
        steer: parsed.delivery == Delivery::Steer,
        delivered: false,
        files: parsed.files.into_iter().map(|file| InboxFile { name: file.name, mime: file.mime }).collect(),
        notice: None,
        scheduled: sent_by_schedule(&id_and_item(item).1["payload"]),
    })
}

fn listed(answer: &Value) -> Option<Vec<InboxPrompt>> {
    let rows = answer.get("data").unwrap_or(answer).as_array()?;
    Some(rows.iter().filter_map(|row| prompt(row, row.pointer("/time/created").and_then(Value::as_f64).unwrap_or(0.0))).collect())
}

fn apply(items: &mut Vec<InboxPrompt>, ty: &str, data: &Value) -> bool {
    let id = data["inboxID"].as_str().unwrap_or_default();
    let at = items.iter().position(|item| item.id == id);
    match (ty, at) {
        ("session.inbox.enqueued", _) => {
            let Some(next) = prompt(data, data["eventCreated"].as_f64().unwrap_or(0.0)) else { return false };
            match at {
                Some(at) => items[at] = next,
                None => items.push(next),
            }
        }
        ("session.inbox.delivered", Some(at)) => items[at].delivered = true,
        ("session.inbox.cancelled", Some(at)) => {
            items.remove(at);
        }
        ("session.inbox.delivery.changed", Some(at)) => items[at].steer = data["delivery"] == "steer",
        _ => return false,
    }
    true
}

/// A prompt that left the listing was given to the agent while nobody listened:
/// its row stays until its message or a history read without it.
fn keep_gone(items: &mut Vec<InboxPrompt>, old: &[InboxPrompt]) {
    let gone: Vec<_> = old.iter().filter(|item| !items.iter().any(|next| next.id == item.id)).cloned().collect();
    items.extend(gone.into_iter().map(|item| InboxPrompt { delivered: true, ..item }));
}

/// Reads the open session's inbox; `reset` empties it first (a new session).
pub(super) fn refresh(reset: bool) {
    let read = with_store(|store| {
        store.chat.inbox_reads += 1;
        store.chat.inbox_changed = false;
        store.chat.inbox_reads
    });
    let followed = with_store(|s| {
        let session = s.chat.transcript.as_ref()?.session.clone();
        let directory = s.directories.get(&session).unwrap_or(&s.chat.project).clone();
        Some((session, s.server.clone(), directory))
    })
    .flatten();
    if reset {
        let session = followed.as_ref().map(|(session, _, _)| session.clone()).unwrap_or_default();
        window_global::<InboxPrompts>().set(InboxPrompts { session, items: Vec::new() });
    }
    let Some((session, server, directory)) = followed else { return };
    if with_store(|store| store.uncreated.contains(&session)) == Some(true) { return; }
    super::connection::spawn(async move {
        let route = folder_route(&format!("/api/session/{}/inbox", encode(&session)), &directory);
        let answer = hub_get(&server, &route).await;
        let (latest, changed) = with_store(|store| (store.chat.inbox_reads, store.chat.inbox_changed)).unzip();
        if latest != read {
            return;
        }
        if changed == Some(true) {
            refresh(false);
            return;
        }
        if let Some(mut items) = answer.ok().as_ref().and_then(listed) {
            let state = window_global::<InboxPrompts>();
            state.with_untracked(|old| keep_gone(&mut items, &old.items));
            let next = InboxPrompts { session, items };
            if state.with_untracked(|old| *old != next) {
                state.set(next);
            }
        }
    });
}

pub(super) fn event(ty: &str, data: &Value) {
    if !ty.starts_with("session.inbox.") {
        return;
    }
    let state = window_global::<InboxPrompts>();
    let mut next = state.get_untracked();
    if data["sessionID"].as_str() != Some(next.session.as_str()) {
        return;
    }
    with_store(|store| store.chat.inbox_changed = true);
    if apply(&mut next.items, ty, data) {
        state.set(next);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn enqueued(id: &str, delivery: &str) -> Value {
        json!({ "sessionID": "s", "inboxID": id, "eventCreated": 7, "item": { "type": "user", "delivery": delivery, "payload": { "text": "Look here" } } })
    }

    #[test]
    fn a_prompt_waits_until_it_is_delivered_or_cancelled() {
        let mut items = Vec::new();
        assert!(apply(&mut items, "session.inbox.enqueued", &enqueued("m1", "steer")));
        assert!(apply(&mut items, "session.inbox.enqueued", &enqueued("m2", "queue")));
        assert_eq!((items[0].text.as_str(), items[0].created, items[0].steer, items[1].steer), ("Look here", 7.0, true, false));
        assert!(apply(&mut items, "session.inbox.delivery.changed", &json!({ "inboxID": "m2", "delivery": "steer" })));
        assert!(items[1].steer);
        assert!(apply(&mut items, "session.inbox.delivered", &json!({ "inboxID": "m1" })));
        assert!(items[0].delivered);
        assert!(apply(&mut items, "session.inbox.cancelled", &json!({ "inboxID": "m2" })));
        assert_eq!(items.len(), 1);
        assert!(!apply(&mut items, "session.inbox.cancelled", &json!({ "inboxID": "gone" })));
    }

    #[test]
    fn a_prompt_that_left_the_listing_counts_as_delivered() {
        let mut old = Vec::new();
        assert!(apply(&mut old, "session.inbox.enqueued", &enqueued("m1", "steer")));
        let mut items = Vec::new();
        keep_gone(&mut items, &old);
        assert_eq!(items.iter().map(|item| (item.id.as_str(), item.delivered)).collect::<Vec<_>>(), [("m1", true)]);
    }

    #[test]
    fn a_waiting_prompt_keeps_that_a_schedule_sent_it() {
        let payload = json!({ "text": "Check the build", "metadata": { "schedule": { "id": "sch_1" } } });
        let rows = json!({ "data": [
            { "id": "m1", "type": "user", "delivery": "queue", "payload": payload, "time": { "created": 3 } },
            { "id": "m2", "type": "user", "delivery": "queue", "payload": { "text": "Mine" }, "time": { "created": 4 } },
        ] });
        assert_eq!(listed(&rows).unwrap().iter().map(|item| item.scheduled).collect::<Vec<_>>(), [true, false]);
        let mut items = Vec::new();
        let mut event = enqueued("m3", "queue");
        event["item"]["payload"] = payload;
        assert!(apply(&mut items, "session.inbox.enqueued", &event));
        assert!(items[0].scheduled);
    }

    #[test]
    fn the_listing_keeps_prompts_and_notices() {
        let rows = json!({ "data": [
            { "id": "m1", "type": "user", "delivery": "steer", "payload": { "text": "One" }, "time": { "created": 3 } },
            { "id": "m2", "type": "synthetic", "delivery": "steer", "payload": { "text": "Two", "description": "Note" }, "time": { "created": 4 } },
            { "id": "m3", "type": "compaction", "time": { "created": 5 } },
        ] });
        let items = listed(&rows).unwrap();
        assert_eq!(items.iter().map(|item| (item.id.as_str(), item.created)).collect::<Vec<_>>(), [("m1", 3.0), ("m2", 4.0)]);
        assert_eq!(items[0].notice, None);
        let record: Value = serde_json::from_str(items[1].notice.as_deref().unwrap()).unwrap();
        assert_eq!((&record["text"], &record["description"]), (&json!("Two"), &json!("Note")));
    }
}
