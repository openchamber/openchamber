//! Live transcripts in the transcript store's shapes: opencode-kit's model
//! (`sessions`, `assistant` steps, tool payloads) becomes the `Message` and
//! `Part` records the native transcript rows and part views read. The engine
//! mirrors the suffix a drain changed; the session switch opens a fresh
//! snapshot.

use opencode_kit::model::{self, Message as KitMessage, Part as KitPart, ToolStatus as KitStatus};

use crate::transcript::model::{FileData, Message, Part, PartKind, Role, ToolCall, ToolStatus};
use crate::transcript::source::{SessionInfo, Snapshot};

use super::with_store;

/// The open session's history in the transcript store's model.
pub(crate) fn snapshot() -> Result<Snapshot, String> {
    let (id, title, directory, messages) = with_store(|store| {
        let transcript = store.transcript.as_ref()?;
        Some((
            transcript.session.clone(),
            store.titles.get(&transcript.session).cloned().unwrap_or_default(),
            store.directories.get(&transcript.session).cloned().unwrap_or_else(|| store.project.clone()),
            transcript.messages.iter().map(message).collect(),
        ))
    })
    .flatten()
    .ok_or("not connected")?;
    if id.is_empty() {
        return Err("no session is open".into());
    }
    Ok(Snapshot { session: SessionInfo { id, title, directory }, messages })
}

/// Mirrors the messages from `from` into the transcript store, and its busy
/// state, after the engine applied a drain.
pub(super) fn mirror(from: usize) {
    let mirrored = with_store(|store| {
        let transcript = store.transcript.as_ref()?;
        if !crate::transcript::store::mirrors_live_session(&transcript.session) { return None; }
        let from = from.min(transcript.messages.len());
        Some((transcript.messages[from..].iter().map(message).collect::<Vec<_>>(), transcript.busy()))
    })
    .flatten();
    if let Some((messages, busy)) = mirrored {
        let replace = from == 0 || crate::transcript::store::message_count() > messages.len() + from;
        crate::transcript::store::apply_live(messages, busy, replace);
    }
}

fn message(message: &KitMessage) -> (Message, Vec<Part>) {
    match message {
        KitMessage::User { id, text } => {
            let text = text_part(format!("{id}:text:0"), id, text, false);
            let mut parts = vec![text.clone()];
            for (index, attachment) in model::user_files(id).iter().enumerate() {
                parts.push(file_part(format!("{id}:file:{index}"), id, attachment));
            }
            (
                Message {
                    id: id.clone(),
                    role: Role::User,
                    created: model::user_created(id).unwrap_or(0) as f64,
                    completed: None,
                    provider_id: None,
                    model_id: None,
                    agent: None,
                    finish: None,
                    error: None,
                    parts: parts.iter().map(|part| part.id.clone()).collect(),
                },
                parts,
            )
        }
        KitMessage::Assistant(step) => {
            let live = step.completed.is_none() && !step.has_error();
            let completed = step.completed.get().map(|at| at as f64);
            let finish = completed.map(|_| if step.has_error() { "error" } else { "stop" }.to_owned());
            let model = step.model.as_deref();
            let parts = step
                .parts
                .iter()
                .enumerate()
                .map(|(index, part)| assistant_part(&step.id, index, part, live))
                .collect::<Vec<_>>();
            (
                Message {
                    id: step.id.clone(),
                    role: Role::Assistant,
                    created: step.created as f64,
                    completed,
                    provider_id: model.map(|model| model.provider.clone()),
                    model_id: model.map(|model| model.id.clone()),
                    agent: step.agent.as_ref().map(|agent| agent.as_ref().to_owned()),
                    finish,
                    error: step.error().map(str::to_owned),
                    parts: parts.iter().map(|part| part.id.clone()).collect(),
                },
                parts,
            )
        }
        KitMessage::Note { id, text, .. } => {
            let part = text_part(format!("{id}:text:0"), id, text, false);
            let mut message = other_message(id.clone());
            message.parts.push(part.id.clone());
            (message, vec![part])
        }
        KitMessage::Compaction(_) | KitMessage::Notice(_) => (other_message(message.id().to_owned()), Vec::new()),
    }
}

fn other_message(id: String) -> Message {
    Message {
        id,
        role: Role::Other,
        created: 0.0,
        completed: None,
        provider_id: None,
        model_id: None,
        agent: None,
        finish: None,
        error: None,
        parts: Vec::new(),
    }
}

fn text_part(id: String, message_id: &str, text: &str, live: bool) -> Part {
    Part {
        id,
        message_id: message_id.to_owned(),
        kind: PartKind::Text,
        text: text.to_owned(),
        live,
        started: None,
        ended: None,
        tool: None,
        name: None,
        file: None,
    }
}

fn file_part(id: String, message_id: &str, attachment: &model::Attachment) -> Part {
    Part {
        id,
        message_id: message_id.to_owned(),
        kind: PartKind::File,
        text: String::new(),
        live: false,
        started: None,
        ended: None,
        tool: None,
        name: Some(attachment.name.clone()),
        file: Some(FileData {
            name: attachment.name.clone(),
            mime: attachment.mime.clone(),
            bytes: attachment.bytes.clone(),
        }),
    }
}

fn assistant_part(message_id: &str, index: usize, part: &KitPart, live: bool) -> Part {
    match part {
        KitPart::Text { text } => text_part(format!("{message_id}:text:{index}"), message_id, text, live),
        KitPart::Reasoning { text, started, completed } => Part {
            id: format!("{message_id}:reasoning:{index}"),
            message_id: message_id.to_owned(),
            kind: PartKind::Reasoning,
            text: text.clone(),
            live: completed.is_none(),
            started: Some(*started as f64),
            ended: completed.get().map(|at| at as f64),
            tool: None,
            name: None,
            file: None,
        },
        KitPart::Tool(tool) => {
            let status = tool_status(&tool.status);
            let text = match status {
                ToolStatus::Error => tool.payload.summary().error().unwrap_or_default().to_owned(),
                _ => tool.payload.output(&tool.status).unwrap_or_default().to_owned(),
            };
            Part {
                id: tool.id.to_string(),
                message_id: message_id.to_owned(),
                kind: PartKind::Tool,
                text,
                live: matches!(tool.status, KitStatus::Pending | KitStatus::Running),
                started: tool.payload.summary().ran().map(|at| at as f64),
                ended: None,
                tool: Some(ToolCall {
                    name: tool.name.to_string(),
                    status,
                    input: tool.payload.input(),
                    metadata: tool.payload.metadata(),
                }),
                name: None,
                file: None,
            }
        }
    }
}

fn tool_status(status: &KitStatus) -> ToolStatus {
    match status {
        KitStatus::Pending => ToolStatus::Pending,
        KitStatus::Running => ToolStatus::Running,
        KitStatus::Completed => ToolStatus::Completed,
        KitStatus::Error => ToolStatus::Error,
    }
}
