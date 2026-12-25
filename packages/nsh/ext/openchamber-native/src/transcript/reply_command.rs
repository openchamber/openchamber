//! Reply commands: the run a code block of a settled reply shows (React's
//! `findReplyCommandRun` in `packages/ui/src/lib/opencode/reply-command.ts`).
//!
//! The synthetic note `runReplyCommand` admits says which reply message and
//! block command a shell row belongs to (`openchamberReplyCommand`); the
//! shell row carries the command's state and output, its completion note
//! (`source: "shell"`) how it ended, and the continuation note
//! (`openchamberReplyCommandContinuation`) that the agent was continued.
//! Everything is read from the transcript store's messages, so React's state
//! needs no second session read.

use nsh_core::prelude::*;
use serde_json::Value;

use super::model::{Message, Role};
use super::store::Store;

/// The note a reply command was started with (`openchamberReplyCommand`).
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PartReplyCommandNote {
    /// The reply message whose code block started it.
    pub reply_message_id: SharedString,
    /// The command that ran.
    pub command: SharedString,
    /// The shell row's message id.
    pub shell_message_id: SharedString,
    /// The id of the synthetic input that continues the agent.
    pub continuation_id: SharedString,
}

/// How a reply command's shell ended (`ShellCompletion` in React).
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PartReplyCommandCompletion {
    /// `"completed"`, `"cancelled"` or `"error"`.
    pub state: SharedString,
    /// The process's exit code, when reported.
    pub exit: Option<i32>,
    /// Whether the shell timed out.
    pub timeout: Option<bool>,
    /// The signal that stopped it, when one did.
    pub signal: Option<SharedString>,
}

/// The run a code block of a settled reply shows (React's `ReplyCommandRun`).
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PartReplyCommandRun {
    /// The synthetic note that started it.
    pub note: PartReplyCommandNote,
    /// The shell row's id (`ShellMessage.shellID`), used for output and stop.
    pub shell_id: SharedString,
    /// `"running"`, `"exited"`, `"timeout"` or `"killed"`.
    pub status: SharedString,
    /// The process's exit code, when it ended.
    pub exit: Option<i32>,
    /// The command's output, raw (the view renders terminal control codes).
    pub output: SharedString,
    /// The completion note, when the shell reported one.
    pub completion: Option<PartReplyCommandCompletion>,
    /// Whether a continuation note for this shell already exists.
    pub continued: bool,
}

fn metadata_of(message: &Message) -> Option<Value> {
    let record: Value = serde_json::from_str(message.notice.as_deref()?).ok()?;
    record.get("metadata").filter(|value| value.is_object()).cloned()
}

fn text_field(value: &Value, key: &str) -> Option<String> {
    value.get(key)?.as_str().filter(|text| !text.is_empty()).map(str::to_owned)
}

fn read_note(metadata: &Value) -> Option<PartReplyCommandNote> {
    let note = metadata.get("openchamberReplyCommand")?;
    Some(PartReplyCommandNote {
        reply_message_id: text_field(note, "replyMessageID")?.into(),
        command: text_field(note, "command")?.into(),
        shell_message_id: text_field(note, "shellMessageID")?.into(),
        continuation_id: text_field(note, "continuationID")?.into(),
    })
}

fn read_completion(metadata: &Value, shell_id: &str) -> Option<PartReplyCommandCompletion> {
    if metadata.get("source")?.as_str()? != "shell" || metadata.get("shellID")?.as_str()? != shell_id {
        return None;
    }
    let state = metadata.get("state")?.as_str()?.to_owned();
    Some(PartReplyCommandCompletion {
        state: state.into(),
        exit: metadata.get("exit").and_then(Value::as_i64).map(|exit| exit as i32),
        timeout: metadata.get("timeout").and_then(Value::as_bool),
        signal: metadata.get("signal").and_then(Value::as_str).map(|signal| SharedString::from(signal.to_owned())),
    })
}

fn continued_from(metadata: &Value, shell_message_id: &str) -> bool {
    metadata
        .get("openchamberReplyCommandContinuation")
        .and_then(|continuation| continuation.get("shellMessageID"))
        .and_then(Value::as_str)
        .is_some_and(|id| id == shell_message_id)
}

struct ShellInfo {
    shell_id: String,
    status: String,
    exit: Option<i32>,
    output: String,
}

/// The shell row's state from its shell tool part (`shell_step` keeps the
/// shell's id, status, exit code and output in its metadata).
fn shell_info(store: &Store, message: &Message) -> ShellInfo {
    let mut info = ShellInfo {
        shell_id: String::new(),
        status: String::from("running"),
        exit: None,
        output: String::new(),
    };
    let mut found_status = false;
    for part_id in &message.parts {
        let Some(tool) = store.reply_part(part_id).and_then(|part| part.tool.as_ref()) else { continue };
        let metadata = &tool.metadata;
        if let Some(id) = text_field(metadata, "shellID") {
            info.shell_id = id;
        }
        if let Some(status) = text_field(metadata, "status") {
            info.status = status;
            found_status = true;
        }
        if let Some(exit) = metadata.get("exit").and_then(Value::as_i64) {
            info.exit = Some(exit as i32);
        }
        if let Some(output) = metadata.get("output").and_then(Value::as_str) {
            info.output = output.to_owned();
        }
    }
    if !found_status && message.completed.is_some() {
        info.status = String::from("exited");
    }
    info
}

fn extra_messages(extras: &str) -> Vec<Message> {
    let Ok(items) = serde_json::from_str::<Vec<Value>>(extras) else { return Vec::new() };
    items
        .into_iter()
        .filter_map(|item| {
            let id = item.get("id")?.as_str().filter(|id| !id.is_empty())?.to_owned();
            let notice = item.get("notice")?.as_str()?.to_owned();
            Some(Message {
                id,
                role: Role::Notice,
                created: 0.0,
                completed: None,
                provider_id: None,
                model_id: None,
                variant: None,
                agent: None,
                finish: None,
                error: None,
                retry: None,
                parts: Vec::new(),
                prompt_origin: None,
                scheduled: false,
                notice: Some(notice),
            })
        })
        .collect()
}

/// React's `findReplyCommandRun`: the newest note naming `reply_message_id`
/// and `command` whose shell row exists, with its shell state, completion and
/// whether the agent already continued from it. `extras` are notes the server
/// has not delivered yet; one the store already holds keeps the store's place,
/// since a reconnect lists old delivered notes after newer ones.
pub fn find(store: &Store, reply_message_id: &str, command: &str, extras: &str) -> Option<PartReplyCommandRun> {
    let extra: Vec<Message> = extra_messages(extras).into_iter().filter(|message| !store.holds_message(&message.id)).collect();
    let mut messages: Vec<&Message> = store.reply_messages().iter().collect();
    messages.extend(extra.iter());
    for message in messages.iter().rev() {
        let Some(metadata) = metadata_of(message) else { continue };
        let Some(note) = read_note(&metadata) else { continue };
        if note.reply_message_id.as_ref() != reply_message_id || note.command.as_ref() != command {
            continue;
        }
        let shell_message_id = note.shell_message_id.as_ref();
        let Some(shell_message) = messages
            .iter()
            .copied()
            .find(|message| message.role == Role::Shell && message.id == shell_message_id)
        else {
            continue;
        };
        let shell = shell_info(store, shell_message);
        let shell_id = if shell.shell_id.is_empty() { shell_message_id.to_owned() } else { shell.shell_id };
        let mut completion = None;
        let mut continued = false;
        for candidate in messages.iter().rev().copied() {
            let Some(metadata) = metadata_of(candidate) else { continue };
            if completion.is_none() {
                completion = read_completion(&metadata, &shell_id);
            }
            if continued_from(&metadata, shell_message_id) {
                continued = true;
            }
            if completion.is_some() && continued {
                break;
            }
        }
        return Some(PartReplyCommandRun {
            note,
            shell_id: shell_id.into(),
            status: shell.status.into(),
            exit: shell.exit,
            output: shell.output.into(),
            completion,
            continued,
        });
    }
    None
}

#[cfg(test)]
mod tests {
    use std::rc::Rc;

    use serde_json::json;

    use super::*;
    use crate::transcript::{
        model::Event,
        source::{Following, Snapshot, TranscriptSource, snapshot_from_json},
    };

    struct Fixed(Snapshot);

    impl TranscriptSource for Fixed {
        fn load(&self) -> Result<Snapshot, String> {
            Ok(self.0.clone())
        }
        fn follow(&self, _sink: Rc<dyn Fn(Vec<Event>)>) -> Following {
            Following::idle()
        }
    }

    fn note(shell: &str) -> Value {
        json!({ "openchamberReplyCommand": { "replyMessageID": "msg_reply", "command": "ls", "shellMessageID": shell, "continuationID": "msg_go" } })
    }

    #[test]
    fn a_delivered_note_listed_again_after_a_newer_one_does_not_bring_the_old_run_back() {
        let message = |id: &str, role: &str, metadata: Value| json!({ "info": { "id": id, "role": role, "metadata": metadata, "time": { "created": 1 } }, "parts": [] });
        let snapshot = snapshot_from_json(&json!({
            "session": { "id": "ses_1", "title": "t", "directory": "/p" },
            "messages": [
                message("note_old", "synthetic", note("shell_old")),
                message("shell_old", "shell", Value::Null),
                message("shell_new", "shell", Value::Null),
            ]
        })).unwrap();
        let mut store = Store::default();
        store.open(&Fixed(snapshot)).unwrap();
        let extra = |id: &str, shell: &str| json!({ "id": id, "notice": json!({ "metadata": note(shell) }).to_string() });

        let extras = json!([extra("note_new", "shell_new"), extra("note_old", "shell_old")]).to_string();
        assert_eq!(find(&store, "msg_reply", "ls", &extras).unwrap().note.shell_message_id.as_ref(), "shell_new");
        assert_eq!(find(&store, "msg_reply", "ls", "[]").unwrap().note.shell_message_id.as_ref(), "shell_old");
        assert!(find(&store, "msg_other", "ls", &extras).is_none());
    }
}
