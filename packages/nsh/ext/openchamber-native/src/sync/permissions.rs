//! Outstanding permission requests of the open session and of the side
//! session followed beside it (the /btw fork), each in a signal of its own.

use nsh_core::prelude::*;
use serde_json::Value;

use super::{Status, encode, folder_route, hub_get, with_store};
use crate::app_window::{self, window_global};

/// A permission request as the cards read it.
#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct PermissionAsk {
    /// The server's request id.
    pub id: String,
    /// The session owning this request.
    pub session: String,
    /// The tool action.
    pub action: String,
    /// What it acts on (commands, paths, patterns).
    pub resources: Vec<String>,
    /// Patterns the server allows the user to save.
    pub save: Vec<String>,
    /// The tool's details as compact JSON, absent when it sent none.
    pub metadata: Option<String>,
    /// The server's note for the user.
    pub message: Option<String>,
    /// The message holding the tool call that asked, absent for other sources.
    pub source_message: Option<String>,
    /// That tool call's id.
    pub source_call: Option<String>,
    /// A reply is awaiting the server.
    pub responding: bool,
}

/// The server's request, as `GET /session/:id/permission` lists it.
#[derive(serde::Deserialize)]
struct WireAsk {
    id: String,
    #[serde(rename = "sessionID")]
    session: String,
    action: String,
    #[serde(default)]
    resources: Vec<String>,
    #[serde(default)]
    save: Vec<String>,
    #[serde(default)]
    metadata: Option<Value>,
    #[serde(default)]
    message: Option<String>,
    #[serde(default)]
    source: Option<Value>,
}

impl From<WireAsk> for PermissionAsk {
    fn from(wire: WireAsk) -> Self {
        let tool = wire.source.filter(|source| source["type"] == "tool");
        let source = |key: &str| tool.as_ref().and_then(|source| source[key].as_str()).map(str::to_owned);
        PermissionAsk {
            id: wire.id,
            session: wire.session,
            action: wire.action,
            resources: wire.resources,
            save: wire.save,
            metadata: wire.metadata.filter(|value| !value.is_null()).map(|value| value.to_string()),
            message: wire.message,
            source_message: source("messageID"),
            source_call: source("id"),
            responding: false,
        }
    }
}

#[derive(Clone, Default, PartialEq, JsObject)]
pub struct PermissionAsks {
    /// Outstanding requests for the session.
    pub items: Vec<PermissionAsk>,
}

/// Whose requests: the open session's or the side session's.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Slot {
    Open,
    Side,
}

thread_local! {
    static SIDE_ASKS: Signal<PermissionAsks> = Owner::detached().run(|| signal(PermissionAsks::default()));
}

/// The signal holding `slot`'s requests.
pub(super) fn asks(slot: Slot) -> Signal<PermissionAsks> {
    match slot {
        Slot::Open => window_global::<PermissionAsks>(),
        Slot::Side => {
            #[derive(Clone)]
            struct Asks(Signal<PermissionAsks>);
            app_window::own(|| Asks(SIDE_ASKS.with(|asks| *asks)), || Asks(app_window::owned(|| signal(PermissionAsks::default())))).0
        }
    }
}

fn revision(slot: Slot) -> u64 {
    with_store(|store| store.chat.permission_reads[slot as usize]).unwrap_or_default()
}

fn advance(slot: Slot) -> u64 {
    with_store(|store| {
        let latest = &mut store.chat.permission_reads[slot as usize];
        *latest += 1;
        *latest
    }).unwrap_or_default()
}

/// The session `slot` follows, with the server and its directory.
fn followed(slot: Slot) -> Option<(String, opencode_kit::client::Server, String)> {
    with_store(|s| {
        let session = match slot {
            Slot::Open => &s.chat.transcript.as_ref()?.session,
            Slot::Side => &s.chat.side.as_ref()?.transcript.session,
        };
        Some((session.clone(), s.server.clone(), s.directories.get(session).unwrap_or(&s.chat.project).clone()))
    })
    .flatten()
}

/// Which slot follows `session`: the open session first.
fn slot_of(session: &str) -> Option<Slot> {
    [Slot::Open, Slot::Side].into_iter().find(|&slot| followed(slot).is_some_and(|(followed, _, _)| followed == session))
}

/// Reads `slot`'s requests again; `reset` empties them first (a new session).
pub(super) fn refresh(slot: Slot, reset: bool) {
    let revision_at = advance(slot);
    let signal = asks(slot);
    if reset {
        signal.set(PermissionAsks::default());
    }
    let Some((session, server, directory)) = followed(slot) else { return };
    if with_store(|store| store.uncreated.contains(&session)) == Some(true) { return; }
    super::connection::spawn(async move {
        let route = folder_route(&format!("/api/session/{}/permission", encode(&session)), &directory);
        let result = hub_get(&server, &route).await.and_then(|answer| {
            let data = answer.get("data").unwrap_or(&answer);
            serde_json::from_value::<Vec<WireAsk>>(data.clone()).map_err(|e| e.to_string())
        });
        if revision(slot) != revision_at {
            return;
        }
        if let Ok(wire) = result {
            let mut items: Vec<PermissionAsk> = wire.into_iter().filter(|ask| ask.session == session).map(PermissionAsk::from).collect();
            signal.update(|old| {
                for ask in &mut items {
                    ask.responding = old.items.iter().any(|a| a.id == ask.id && a.responding);
                }
                old.items = items;
            });
        }
    });
}

/// A request appeared or was answered: the slot whose session it is reads again.
pub(super) fn event(kind: &str, data: &Value) {
    if !matches!(kind, "permission.asked" | "permission.replied") {
        return;
    }
    let Some(session) = data["sessionID"].as_str() else { return };
    let answered = (kind == "permission.replied").then(|| data["requestID"].as_str()).flatten();
    for slot in [Slot::Open, Slot::Side] {
        if followed(slot).is_some_and(|(followed, _, _)| followed == session) {
            if let Some(id) = answered {
                asks(slot).update(|s| s.items.retain(|a| a.id != id));
            }
            refresh(slot, false);
        }
    }
}

fn gone(result: &Result<(), String>) -> bool {
    result.as_ref().is_err_and(|error| error.ends_with("http status: 404"))
}

/// The reply's body: only a refusal carries the user's note.
fn reply_body(reply: &str, note: Option<&str>) -> Value {
    let mut body = serde_json::json!({ "decision": reply });
    if let Some(note) = note.map(str::trim).filter(|note| !note.is_empty() && reply == "reject") {
        body["message"] = note.into();
    }
    body
}

pub(super) async fn respond(session: String, id: String, reply: String, note: Option<String>) -> Result<(), String> {
    if global::<Status>().with_untracked(|state| state.state != "open") {
        return Err("The server is offline".into());
    }
    let slot = slot_of(&session).ok_or("Session is not open")?;
    let (_, server, _) = followed(slot).ok_or("Session is not open")?;
    let signal = asks(slot);
    let available = signal.with_untracked(|state| state.items.iter().any(|ask|
        ask.id == id && ask.session == session && !ask.responding && match reply.as_str() {
            "always" => !ask.save.is_empty(), "once" | "reject" => true, _ => false
        }));
    if !available {
        return Err("Permission response is unavailable".into());
    }
    signal.update(|s| {
        if let Some(ask) = s.items.iter_mut().find(|a| a.id == id) {
            ask.responding = true;
        }
    });
    let request = encode(&id);
    let owner = encode(&session);
    let route = format!("/api/session/{owner}/permission/{request}/reply");
    let result = super::hub_write(server, "POST", route, Some(reply_body(&reply, note.as_deref()))).await.map(|_| ());
    if followed(slot).is_some_and(|(followed, _, _)| followed == session) {
        if result.is_ok() || gone(&result) {
            advance(slot);
            signal.update(|s| s.items.retain(|a| a.id != id));
            refresh(slot, false);
        } else {
            signal.update(|s| {
                if let Some(a) = s.items.iter_mut().find(|a| a.id == id) {
                    a.responding = false;
                }
            });
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::{PermissionAsk, WireAsk, gone, reply_body};

    #[test]
    fn only_a_missing_request_is_gone() {
        assert!(gone(&Err("POST /api/session/s/permission/p/reply: Permission not found: http status: 404".into())));
        assert!(!gone(&Err("POST /api/session/s/permission/p/reply: http status: 500".into())));
        assert!(!gone(&Ok(())));
    }

    #[test]
    fn only_a_refusal_carries_the_trimmed_note() {
        assert_eq!(reply_body("reject", Some("  Use ./docs  ")), serde_json::json!({ "decision": "reject", "message": "Use ./docs" }));
        assert_eq!(reply_body("reject", Some("  ")), serde_json::json!({ "decision": "reject" }));
        assert_eq!(reply_body("once", Some("Use ./docs")), serde_json::json!({ "decision": "once" }));
    }

    #[test]
    fn a_listed_request_keeps_what_the_card_shows() {
        let wire: WireAsk = serde_json::from_value(serde_json::json!({
            "id": "per_1", "sessionID": "ses_fork", "action": "bash", "resources": ["git status"],
            "save": ["git *"], "metadata": { "command": "git status" }, "message": "Run it?",
            "source": { "type": "tool", "messageID": "msg_1", "id": "call_1" }
        }))
        .unwrap();
        let ask = PermissionAsk::from(wire);
        assert_eq!(ask.resources, ["git status"]);
        assert_eq!(ask.metadata.as_deref(), Some(r#"{"command":"git status"}"#));
        assert_eq!(ask.message.as_deref(), Some("Run it?"));
        assert_eq!((ask.source_message.as_deref(), ask.source_call.as_deref()), (Some("msg_1"), Some("call_1")));
        let bare: WireAsk = serde_json::from_value(serde_json::json!({ "id": "per_2", "sessionID": "s", "action": "read" })).unwrap();
        let bare = PermissionAsk::from(bare);
        assert!(bare.resources.is_empty() && bare.metadata.is_none());
    }
}
