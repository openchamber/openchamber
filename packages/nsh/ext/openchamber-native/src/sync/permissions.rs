//! Outstanding permission requests of the open session and of the side
//! sessions followed beside it (/btw and the side panel), each in a signal of its own.

use nsh_core::prelude::*;
use serde_json::Value;

use super::{Place, encode, hub_get, in_session_folder, with_store};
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

/// Whose requests: the open session's or those of the side session in a place.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Slot {
    Open,
    Side(Place),
}

impl Slot {
    pub(super) const ALL: [Self; 1 + Place::ALL.len()] = [Self::Open, Self::Side(Place::Btw), Self::Side(Place::Panel)];

    fn index(self) -> usize {
        match self {
            Self::Open => 0,
            Self::Side(place) => 1 + place as usize,
        }
    }
}

#[derive(Clone, Copy)]
struct SideAsks([Signal<PermissionAsks>; Place::ALL.len()]);

impl SideAsks {
    fn new() -> Self {
        Self(Place::ALL.map(|_| signal(PermissionAsks::default())))
    }
}

thread_local! {
    static SIDE_ASKS: SideAsks = Owner::detached().run(SideAsks::new);
}

/// The signal holding `slot`'s requests.
pub(super) fn asks(slot: Slot) -> Signal<PermissionAsks> {
    match slot {
        Slot::Open => window_global::<PermissionAsks>(),
        Slot::Side(place) => app_window::own(|| SIDE_ASKS.with(|asks| *asks), || app_window::owned(SideAsks::new)).0[place as usize],
    }
}

fn revision(slot: Slot) -> u64 {
    with_store(|store| store.chat.permission_reads[slot.index()]).unwrap_or_default()
}

fn advance(slot: Slot) -> u64 {
    with_store(|store| {
        let latest = &mut store.chat.permission_reads[slot.index()];
        *latest += 1;
        *latest
    }).unwrap_or_default()
}

/// The session `slot` follows, with the server.
fn followed(slot: Slot) -> Option<(String, opencode_kit::client::Server)> {
    with_store(|s| {
        let session = match slot {
            Slot::Open => &s.chat.transcript.as_ref()?.session,
            Slot::Side(place) => &s.chat.side(place)?.transcript.session,
        };
        Some((session.clone(), s.server.clone()))
    })
    .flatten()
}

fn is_responding(slot: Slot, id: &str) -> bool {
    asks(slot).with_untracked(|state| state.items.iter().any(|ask| ask.id == id && ask.responding))
}

/// The slots that follow `session`: it can show in several places at once.
fn slots_of(session: &str) -> impl Iterator<Item = Slot> {
    Slot::ALL.into_iter().filter(move |&slot| followed(slot).is_some_and(|(followed, _)| followed == session))
}

/// Reads `slot`'s requests again; `reset` empties them first (a new session).
pub(super) fn refresh(slot: Slot, reset: bool) {
    let revision_at = advance(slot);
    let signal = asks(slot);
    if reset {
        signal.set(PermissionAsks::default());
    }
    let Some((session, server)) = followed(slot) else { return };
    if with_store(|store| store.uncreated.contains(&session)) == Some(true) { return; }
    let server = in_session_folder(server, &session);
    super::connection::spawn(async move {
        let route = format!("/api/session/{}/permission", encode(&session));
        let result = hub_get(&server, &route).await.and_then(|answer| {
            let data = answer.get("data").unwrap_or(&answer);
            serde_json::from_value::<Vec<WireAsk>>(data.clone()).map_err(|e| e.to_string())
        });
        if revision(slot) != revision_at {
            return;
        }
        if let Ok(wire) = result {
            let mut items: Vec<PermissionAsk> = wire.into_iter().filter(|ask| ask.session == session).map(PermissionAsk::from).collect();
            // A place opened while another one's answer is on its way must not offer a second one.
            for ask in &mut items {
                ask.responding = Slot::ALL.into_iter().any(|slot| is_responding(slot, &ask.id));
            }
            signal.update(|asks| asks.items = items);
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
    for slot in slots_of(session) {
        if let Some(id) = answered {
            asks(slot).update(|s| s.items.retain(|a| a.id != id));
        }
        refresh(slot, false);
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
    if super::status().with_untracked(|state| state.state != "open") {
        return Err("The server is offline".into());
    }
    let slot = slots_of(&session).next().ok_or("Session is not open")?;
    let (_, server) = followed(slot).ok_or("Session is not open")?;
    let available = slots_of(&session).any(|slot| asks(slot).with_untracked(|state| state.items.iter().any(|ask|
        ask.id == id && ask.session == session && !ask.responding && match reply.as_str() {
            "always" => !ask.save.is_empty(), "once" | "reject" => true, _ => false
        })));
    if !available {
        return Err("Permission response is unavailable".into());
    }
    let responding = |slot: Slot, responding: bool| asks(slot).update(|s| {
        if let Some(ask) = s.items.iter_mut().find(|a| a.id == id) {
            ask.responding = responding;
        }
    });
    slots_of(&session).for_each(|slot| responding(slot, true));
    let request = encode(&id);
    let owner = encode(&session);
    let route = format!("/api/session/{owner}/permission/{request}/reply");
    let result = super::hub_write(in_session_folder(server, &session), "POST", route, Some(reply_body(&reply, note.as_deref()))).await.map(|_| ());
    for slot in slots_of(&session) {
        if result.is_ok() || gone(&result) {
            advance(slot);
            asks(slot).update(|s| s.items.retain(|a| a.id != id));
            refresh(slot, false);
        } else {
            responding(slot, false);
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
