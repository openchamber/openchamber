//! What the screens show of a transcript, projected from opencode-kit's
//! model: the rows TSX lays out (structure, rarely changing) apart from each
//! row's text (changing with every streamed token, read only by Rust).

use nsh_core::prelude::*;
use opencode_kit::model::{Message, Part, ToolStatus};

pub(super) fn project_suffix(messages: &[Message], from: usize) -> (usize, Vec<Row>) {
    let from = from.min(messages.len());
    (from, messages[from..].iter().map(row).collect())
}

/// One message of the open session, as the transcript lists it. Its text is
/// not here: [`super::MessageText`] reads it in Rust, so a streamed token
/// changes no row and reaches no TSX.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct Row {
    /// The message's id, the key of its text.
    pub id: String,
    /// `user`, `assistant`, `shell`, `compaction` or `notice`.
    pub role: String,
    /// The tool calls of an assistant step, in order.
    pub tools: Vec<ToolRow>,
    /// The step is still producing output.
    pub open: bool,
}

/// A tool call of an assistant step.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct ToolRow {
    /// The call's id.
    pub id: String,
    /// What the call shows as its title (the tool's name, its target).
    pub title: String,
    /// `pending`, `running`, `completed` or `error`.
    pub status: String,
}

/// The row of `message`.
pub fn row(message: &Message) -> Row {
    match message {
        Message::User { id, .. } => Row { id: id.clone(), role: "user".into(), ..Row::default() },
        Message::Assistant(step) => Row {
            id: step.id.clone(),
            role: "assistant".into(),
            tools: step
                .parts
                .iter()
                .filter_map(|part| match part {
                    Part::Tool(tool) => Some(ToolRow {
                        id: tool.id.to_string(),
                        title: tool.title(),
                        status: status(&tool.status).into(),
                    }),
                    _ => None,
                })
                .collect(),
            open: step.completed.is_none() && !step.has_error(),
        },
        Message::Note { id, .. } => Row { id: id.clone(), role: "shell".into(), ..Row::default() },
        Message::Compaction(_) => Row { id: message.id().to_owned(), role: "compaction".into(), ..Row::default() },
        Message::Notice(_) => Row { id: message.id().to_owned(), role: "notice".into(), ..Row::default() },
    }
}

/// The Markdown a message's row shows: the user's prompt, or the text parts
/// of an assistant step one after another. A step's text grows only at its
/// end while it streams, so `TextView` re-reads only its last block.
pub fn text(message: &Message) -> String {
    match message {
        Message::User { text, .. } | Message::Note { text, .. } => text.clone(),
        Message::Assistant(step) => {
            let mut out = String::new();
            for part in step.parts.iter() {
                if let Part::Text { text, .. } = part {
                    if !out.is_empty() && !text.is_empty() {
                        out.push_str("\n\n");
                    }
                    out.push_str(text);
                }
            }
            if out.is_empty()
                && let Some(error) = step.error()
            {
                out.push_str(error);
            }
            out
        }
        Message::Compaction(_) => "Context compacted".into(),
        Message::Notice(_) => String::new(),
    }
}

fn status(status: &ToolStatus) -> &'static str {
    match status {
        ToolStatus::Pending => "pending",
        ToolStatus::Running => "running",
        ToolStatus::Completed => "completed",
        ToolStatus::Error => "error",
    }
}

#[cfg(test)]
mod tests {
    mod recording;
    use opencode_kit::model::{Assistant, Message, OptTimestamp, Part, Parts, ToolPayload, ToolStatus, Transcript};
    use serde_json::json;

    use super::{row, text};

    #[test]
    fn a_tail_delta_does_not_project_the_preceding_924_messages() {
        // opencode-kit tracks open parts by message ID across transcripts.
        let tail_id = "msg_rows_projection_tail";
        let make_step = |index| Message::Assistant(Assistant {
            id: format!("msg_rows_projection_{index}"),
            completed: OptTimestamp::some(1),
            parts: Parts::from_vec(vec![
                Part::tool("call", "glob", ToolStatus::Completed, Vec::new(), ToolPayload::default()),
                Part::Text { text: "Fixture".into(), completed: OptTimestamp::some(1) },
            ]),
            ..Assistant::default()
        });
        let mut t = Transcript {
            session: "long".into(), messages: (0..924).map(make_step).collect(), ..Transcript::default()
        };
        for ty in ["session.step.started", "session.text.started"] {
            assert!(t.apply(ty, &json!({ "sessionID": "long", "assistantMessageID": tail_id }), 1));
        }
        let projected: Vec<_> = t.messages.iter().map(row).collect();
        let at = t.apply_from("session.text.delta", &json!({
            "sessionID": "long", "assistantMessageID": tail_id, "delta": "Hello",
        }), 1).unwrap();
        let (from, suffix) = super::project_suffix(&t.messages, at);
        assert_eq!(from, 924);
        assert_eq!(suffix, projected[from..]);
        assert_eq!(text(&t.messages[from]), "Hello");
        assert!(t.apply("session.text.ended", &json!({ "sessionID": "long", "assistantMessageID": tail_id }), 1));
    }

    fn apply(t: &mut Transcript, ty: &str, data: serde_json::Value) {
        t.apply(ty, &data, 1);
    }

    #[test]
    fn deltas_grow_the_text_and_leave_the_rows_alone() {
        let mut t = Transcript { session: "ses_1".into(), ..Transcript::default() };
        apply(&mut t, "session.prompted", json!({ "sessionID": "ses_1", "messageID": "msg_u", "text": "hi" }));
        apply(&mut t, "session.step.started", json!({ "sessionID": "ses_1", "assistantMessageID": "msg_a" }));
        apply(&mut t, "session.text.started", json!({ "sessionID": "ses_1", "assistantMessageID": "msg_a" }));
        let rows: Vec<_> = t.messages.iter().map(row).collect();
        assert_eq!(rows.iter().map(|r| r.role.as_str()).collect::<Vec<_>>(), ["user", "assistant"]);
        assert!(rows[1].open);
        for delta in ["Hel", "lo ", "**wor", "ld**"] {
            apply(&mut t, "session.text.delta", json!({ "sessionID": "ses_1", "assistantMessageID": "msg_a", "delta": delta }));
            assert_eq!(t.messages.iter().map(row).collect::<Vec<_>>(), rows);
        }
        assert_eq!(text(&t.messages[0]), "hi");
        assert_eq!(text(&t.messages[1]), "Hello **world**");
    }
}
