use std::cell::Cell;

use nsh_core::prelude::*;
use serde_json::Value;

use super::{Status, encode, off_thread, with_store};

#[derive(Clone, Debug, Default, PartialEq, JsObject, serde::Deserialize)]
pub struct PermissionAsk {
    /// The server's request id.
    pub id: String,
    /// The session owning this request.
    #[serde(rename = "sessionID")]
    pub session: String,
    /// The tool action.
    pub action: String,
    /// Patterns the server allows the user to save.
    #[serde(default)]
    pub save: Vec<String>,
    /// A reply is awaiting the server.
    #[serde(skip)]
    pub responding: bool,
}

#[derive(Clone, Default, PartialEq, JsObject)]
pub struct PermissionAsks {
    /// Outstanding requests for the open session.
    pub items: Vec<PermissionAsk>,
}

thread_local! { static REVISION: Cell<u64> = const { Cell::new(0) }; }

fn advance() -> u64 {
    REVISION.with(|v| { v.set(v.get() + 1); v.get() })
}

pub(super) fn refresh(reset: bool) {
    let revision = advance();
    if reset { global::<PermissionAsks>().set(PermissionAsks::default()); }
    let Some((session, server, directory)) = with_store(|s| {
        let session = &s.transcript.as_ref()?.session;
        Some((session.clone(), s.server.clone(), s.directories.get(session).unwrap_or(&s.project).clone()))
    }).flatten() else { return };
    spawn(async move {
        let route = format!("/api/session/{}/permission?location%5Bdirectory%5D={}", encode(&session), encode(&directory));
        let result = off_thread(move || -> Result<Vec<PermissionAsk>, String> {
            let answer = server.get(&route).map_err(|e| e.to_string())?;
            let data = answer.get("data").unwrap_or(&answer);
            serde_json::from_value(data.clone()).map_err(|e| e.to_string())
        }).await;
        if REVISION.with(Cell::get) != revision { return; }
        if let Ok(Ok(mut items)) = result {
            items.retain(|ask| ask.session == session);
            global::<PermissionAsks>().update(|old| {
                for ask in &mut items {
                    ask.responding = old.items.iter().any(|a| a.id == ask.id && a.responding);
                }
                old.items = items;
            });
        }
    });
}

pub(super) fn event(kind: &str, data: &Value) {
    if !matches!(kind, "permission.asked" | "permission.replied") { return; }
    if with_store(|s| s.transcript.as_ref().is_some_and(|t| Some(t.session.as_str()) == data["sessionID"].as_str())) == Some(true) {
        refresh(false);
    }
}

pub(super) async fn respond(session: String, id: String, reply: String) -> Result<(), String> {
    if global::<Status>().with_untracked(|state| state.state != "open") {
        return Err("The server is offline".into());
    }
    let (server, directory) = with_store(|s| {
        s.transcript.as_ref().filter(|t| t.session == session)
            .map(|_| (s.server.clone(), s.directories.get(&session).unwrap_or(&s.project).clone()))
    }).flatten().ok_or("Session is not open")?;
    let asks = global::<PermissionAsks>();
    let available = asks.with_untracked(|state| state.items.iter().any(|ask|
        ask.id == id && ask.session == session && !ask.responding && match reply.as_str() {
            "always" => !ask.save.is_empty(), "once" | "reject" => true, _ => false
        }));
    if !available { return Err("Permission response is unavailable".into()); }
    asks.update(|s| { if let Some(ask) = s.items.iter_mut().find(|a| a.id == id) { ask.responding = true; } });
    let request = encode(&id);
    let owner = encode(&session);
    let route = format!("/api/session/{owner}/permission/{request}/reply?location%5Bdirectory%5D={}", encode(&directory));
    let result = off_thread(move || server.write("POST", &route, Some(serde_json::json!({ "decision": reply })))
        .map(|_| ()).map_err(|e| e.to_string())).await.and_then(|r| r);
    if with_store(|s| s.transcript.as_ref().is_some_and(|t| t.session == session)) == Some(true) {
        if result.is_ok() {
            advance();
            asks.update(|s| s.items.retain(|a| a.id != id));
            refresh(false);
        } else {
            asks.update(|s| { if let Some(a) = s.items.iter_mut().find(|a| a.id == id) { a.responding = false; } });
        }
    }
    result
}
