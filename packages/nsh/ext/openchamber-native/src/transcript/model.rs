//! The transcript's data in OpenChamber's domain shapes
//! (`packages/ui/src/lib/opencode/model.ts`): messages, their parts, and
//! the sync events that change them (`events.ts`, `SyncEvent`). A source
//! (recorded fixtures now, the live data layer later) hands these over; the
//! store keeps them and the views read them.

use std::sync::Arc;

use serde_json::Value;

use super::terminal_output;

/// Who wrote a message.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    User,
    Assistant,
    /// Synthetic, system, shell, compaction and the switch notices: shown as
    /// a notice line, if at all.
    Other,
    /// A shell command the person ran from the composer.
    Shell,
    /// A message the server or the app wrote; `notice` holds it.
    Notice,
    /// The session came to rest.
    Idle,
}

impl Role {
    pub fn name(self) -> &'static str {
        match self {
            Role::User => "user",
            Role::Assistant => "assistant",
            Role::Other => "other",
            Role::Shell => "shell",
            Role::Notice => "notice",
            Role::Idle => "idle",
        }
    }
}

/// A message without its parts' bodies.
#[derive(Debug, Clone, PartialEq)]
pub struct Message {
    pub id: String,
    pub role: Role,
    pub created: f64,
    pub completed: Option<f64>,
    pub provider_id: Option<String>,
    pub model_id: Option<String>,
    pub variant: Option<String>,
    pub agent: Option<String>,
    pub finish: Option<String>,
    pub error: Option<String>,
    pub retry: Option<String>,
    pub parts: Vec<String>,
    pub prompt_origin: Option<(String, Option<String>)>,
    /// Whether a schedule sent the prompt.
    pub scheduled: bool,
    /// The server's message behind a [`Role::Notice`], as JSON.
    pub notice: Option<String>,
}

/// What a part is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PartKind {
    Text,
    Reasoning,
    Tool,
    File,
    Agent,
}

impl PartKind {
    pub fn name(self) -> &'static str {
        match self {
            PartKind::Text => "text",
            PartKind::Reasoning => "reasoning",
            PartKind::Tool => "tool",
            PartKind::File => "file",
            PartKind::Agent => "agent",
        }
    }
}

/// Where a tool call is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolStatus {
    Pending,
    Running,
    Completed,
    Error,
}

impl ToolStatus {
    pub fn name(self) -> &'static str {
        match self {
            ToolStatus::Pending => "pending",
            ToolStatus::Running => "running",
            ToolStatus::Completed => "completed",
            ToolStatus::Error => "error",
        }
    }

    fn parse(value: &str) -> Self {
        match value {
            "running" => ToolStatus::Running,
            "completed" => ToolStatus::Completed,
            "error" => ToolStatus::Error,
            _ => ToolStatus::Pending,
        }
    }
}

/// A file on a message: its bytes, for a preview.
#[derive(Debug, Clone, PartialEq)]
pub struct FileData {
    pub name: String,
    pub mime: String,
    pub bytes: Arc<[u8]>,
    pub url: Option<String>,
}

/// One part of a message.
#[derive(Debug, Clone, PartialEq)]
pub struct Part {
    pub id: String,
    pub message_id: String,
    pub kind: PartKind,
    /// Text and reasoning: the text; a tool: its output (or error).
    pub text: String,
    /// The text is still arriving.
    pub live: bool,
    pub started: Option<f64>,
    pub ended: Option<f64>,
    pub tool: Option<ToolCall>,
    /// A file: its name; an agent: its name.
    pub name: Option<String>,
    /// A file's bytes and media type.
    pub file: Option<FileData>,
}

/// A tool part's call.
#[derive(Debug, Clone, PartialEq)]
pub struct ToolCall {
    /// The call's id (`callID`), which answers to the call name it.
    pub call_id: String,
    pub name: String,
    pub status: ToolStatus,
    pub input: Value,
    pub pending_raw: Option<String>,
    pub metadata: Value,
}

impl ToolCall {
    /// The files a file tool changed (`metadata.files`).
    pub(super) fn files(&self) -> impl Iterator<Item = &Value> {
        self.metadata.get("files").and_then(Value::as_array).into_iter().flatten()
    }

    /// The change a file tool made, as a unified patch (several files one
    /// after another).
    pub fn patch(&self) -> Option<String> {
        if let Some(diff) = self.metadata.get("diff").and_then(Value::as_str) {
            return Some(diff.to_owned());
        }
        let patches: Vec<&str> = self.files().filter_map(|file| file.get("patch").and_then(Value::as_str)).collect();
        (!patches.is_empty()).then(|| patches.join("\n"))
    }

    /// Lines added and removed by the change.
    pub fn line_counts(&self) -> (u32, u32) {
        let count = |file: &Value, key: &str| file.get(key).and_then(Value::as_u64).unwrap_or(0) as u32;
        let (mut added, mut removed) = (0, 0);
        let mut counted = false;
        for file in self.files() {
            if file.get("additions").is_some() || file.get("deletions").is_some() {
                counted = true;
                added += count(file, "additions");
                removed += count(file, "deletions");
            }
        }
        if counted {
            return (added, removed);
        }
        let Some(patch) = self.patch() else {
            return (0, 0);
        };
        for line in patch.lines() {
            if line.starts_with("+++") || line.starts_with("---") {
                continue;
            }
            if line.starts_with('+') {
                added += 1;
            } else if line.starts_with('-') {
                removed += 1;
            }
        }
        (added, removed)
    }

    pub fn can_background(&self) -> bool {
        let starts_work = |tool: &str| matches!(plain_tool_name(tool).as_str(), "shell" | "subagent");
        if self.status != ToolStatus::Running {
            return false;
        }
        if starts_work(&self.name) {
            return true;
        }
        let text = |value: &Value, key: &str| {
            value.get(key).and_then(Value::as_str).map(str::trim).filter(|text| !text.is_empty()).map(str::to_owned)
        };
        let running = |value: &Value| text(value, "status").as_deref() == Some("running");
        let metadata = &self.metadata;
        plain_tool_name(&self.name) == "execute"
            && (text(metadata, "shellID").is_some()
                || (running(metadata) && (text(metadata, "sessionID").is_some() || text(metadata, "sessionId").is_some()))
                || metadata.get("toolCalls").and_then(Value::as_array).into_iter().flatten().any(|call| {
                    running(call) && text(call, "tool").is_some_and(|tool| starts_work(&tool))
                }))
    }

    fn input_str(&self, key: &str) -> Option<&str> {
        self.input.get(key).and_then(Value::as_str).filter(|s| !s.is_empty())
    }

    /// What the call acts on, for its row: a path, a pattern, a command.
    pub fn target(&self) -> Option<String> {
        for key in ["filePath", "path", "pattern", "command", "url", "query", "description", "prompt"] {
            if let Some(value) = self.input_str(key) {
                let line = value.lines().next().unwrap_or(value);
                return Some(line.to_owned());
            }
        }
        None
    }
}

/// What a failed call shows: its error, or, for a command the user stopped, what the command had
/// printed without the note the server adds for the model (React's `toInterruptedShellPart`).
pub fn failure_text(tool: &str, metadata: &Value, output: Option<&str>, error: &str) -> String {
    if plain_tool_name(tool) != "shell" || metadata.get("interrupted") != Some(&Value::Bool(true)) {
        return error.to_owned();
    }
    let text = output.unwrap_or(error);
    let note = metadata.get("notice").and_then(Value::as_str).filter(|note| !note.is_empty());
    match note.and_then(|note| text.strip_suffix(note)) {
        Some(printed) => terminal_output::render(printed.trim_end()).into_owned(),
        None => terminal_output::render(text).into_owned(),
    }
}

fn plain_tool_name(name: &str) -> String {
    let name = name.trim().to_lowercase();
    let name = match name.rsplit_once(':') {
        Some((head, index)) if !index.is_empty() && index.bytes().all(|byte| byte.is_ascii_digit()) => head,
        _ => &name,
    };
    name.split('.').rfind(|segment| !segment.is_empty()).unwrap_or(name).to_owned()
}

fn number(value: &Value, path: &[&str]) -> Option<f64> {
    let mut at = value;
    for key in path {
        at = at.get(key)?;
    }
    at.as_f64()
}

fn string(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).map(str::to_owned)
}

/// A message's record from its JSON (`model.ts` `Message`), without parts.
pub fn message_from_json(info: &Value) -> Option<Message> {
    let id = string(info, "id")?;
    let role = match info.get("role").and_then(Value::as_str)? {
        "user" => Role::User,
        "assistant" => Role::Assistant,
        "shell" => Role::Shell,
        "idle" => Role::Idle,
        "compaction" | "synthetic" | "system" | "skill" | "location-switched" | "agent-switched" | "model-switched" => Role::Notice,
        _ => Role::Other,
    };
    Some(Message {
        id,
        role,
        notice: (role == Role::Notice).then(|| info.to_string()),
        prompt_origin: info.pointer("/metadata/openchamber/promptedBy").and_then(|origin| {
            let id = origin["sessionID"].as_str()?.trim();
            let title = origin["title"].as_str().map(str::trim).filter(|title| !title.is_empty()).map(str::to_owned);
            (!id.is_empty()).then(|| (id.to_owned(), title))
        }),
        scheduled: role == Role::User && opencode_kit::model::sent_by_schedule(info),
        created: number(info, &["time", "created"]).unwrap_or(0.0),
        completed: number(info, &["time", "completed"]),
        provider_id: string(info, "providerID"),
        model_id: string(info, "modelID"),
        variant: string(info, "variant"),
        agent: string(info, "agent"),
        finish: string(info, "finish"),
        error: info.get("error").map(Value::to_string),
        retry: info.get("retry").filter(|retry| retry.is_object()).map(Value::to_string),
        parts: Vec::new(),
    })
}

fn data_url_bytes(url: &str) -> Option<Vec<u8>> {
    let (head, payload) = url.strip_prefix("data:")?.split_once(',')?;
    if !head.ends_with(";base64") {
        return None;
    }
    opencode_kit::model::base64_decode(payload)
}

/// A part's record from its JSON (`model.ts` `Part`).
pub fn part_from_json(part: &Value) -> Option<Part> {
    let id = string(part, "id")?;
    let message_id = string(part, "messageID")?;
    let kind = match part.get("type").and_then(Value::as_str)? {
        "text" => PartKind::Text,
        "reasoning" => PartKind::Reasoning,
        "tool" => PartKind::Tool,
        "file" => PartKind::File,
        "agent" => PartKind::Agent,
        _ => return None,
    };
    let mut record = Part {
        id,
        message_id,
        kind,
        text: String::new(),
        live: false,
        started: number(part, &["time", "start"]),
        ended: number(part, &["time", "end"]),
        tool: None,
        name: None,
        file: None,
    };
    match kind {
        PartKind::Text | PartKind::Reasoning => {
            record.text = string(part, "text").unwrap_or_default();
            record.live = record.started.is_some() && record.ended.is_none();
        }
        PartKind::Tool => {
            let state = part.get("state").cloned().unwrap_or(Value::Null);
            let status = ToolStatus::parse(state.get("status").and_then(Value::as_str).unwrap_or("pending"));
            record.text = match status {
                ToolStatus::Error => failure_text(
                    &string(part, "tool").unwrap_or_default(),
                    state.get("metadata").unwrap_or(&Value::Null),
                    string(&state, "output").as_deref(),
                    &string(&state, "error").unwrap_or_default(),
                ),
                _ => string(&state, "output").unwrap_or_default(),
            };
            record.started = number(&state, &["time", "start"]);
            record.ended = number(&state, &["time", "end"]);
            record.tool = Some(ToolCall {
                call_id: string(part, "callID").unwrap_or_else(|| record.id.clone()),
                name: string(part, "tool").unwrap_or_default(),
                status,
                input: state.get("input").cloned().unwrap_or(Value::Null),
                pending_raw: (status == ToolStatus::Pending).then(|| string(&state, "input")).flatten(),
                metadata: state.get("metadata").cloned().unwrap_or(Value::Null),
            });
        }
        PartKind::File => {
            record.name = string(part, "filename").or_else(|| string(part, "name"));
            let mime = string(part, "mime").unwrap_or_default();
            let url = string(part, "url").or_else(|| part.get("source").and_then(|source| string(source, "url")));
            let bytes = url.as_deref().and_then(data_url_bytes).unwrap_or_default();
            let url = url.filter(|url| url.starts_with("file:"));
            record.file = Some(FileData { name: record.name.clone().unwrap_or_default(), mime, bytes: bytes.into(), url });
        }
        PartKind::Agent => record.name = string(part, "name"),
    }
    Some(record)
}

/// A change to the transcript, as the data layer reports it (`SyncEvent`).
#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    MessageUpdated(Message),
    MessagePatched { message_id: String, completed: Option<f64>, finish: Option<String>, error: Option<String> },
    MessageRemoved(String),
    PartUpdated(Part),
    PartsReplaced { message_id: String, parts: Vec<Part> },
    /// Text appended to a text or reasoning part.
    TextDelta { part_id: String, delta: String },
    ToolCalled { part_id: String, input: Value, start: f64 },
    ToolProgress { part_id: String, metadata: Value },
    ToolSettled { part_id: String, ok: bool, output: String, printed: Option<String>, metadata: Option<Value>, end: f64 },
    Busy(bool),
}

/// The events one `SyncEvent` JSON carries for the transcript; others are
/// none of its business.
pub fn event_from_json(event: &Value) -> Option<Event> {
    let props = event.get("properties")?;
    Some(match event.get("type")?.as_str()? {
        "message.updated" => Event::MessageUpdated(message_from_json(props.get("info")?)?),
        "message.patched" => {
            let patch = props.get("patch")?;
            Event::MessagePatched {
                message_id: string(props, "messageID")?,
                completed: number(patch, &["time", "completed"]),
                finish: string(patch, "finish"),
                error: patch.get("error").map(Value::to_string),
            }
        }
        "message.removed" => Event::MessageRemoved(string(props, "messageID")?),
        "message.part.updated" => Event::PartUpdated(part_from_json(props.get("part")?)?),
        "message.parts.replaced" => Event::PartsReplaced {
            message_id: string(props, "messageID")?,
            parts: props.get("parts")?.as_array()?.iter().filter_map(part_from_json).collect(),
        },
        "message.part.delta" => {
            if props.get("field").and_then(Value::as_str) != Some("text") {
                return None;
            }
            Event::TextDelta { part_id: string(props, "partID")?, delta: string(props, "delta")? }
        }
        "message.tool.transition" => {
            let part_id = string(props, "partID")?;
            let transition = props.get("transition")?;
            match transition.get("kind")?.as_str()? {
                "called" => Event::ToolCalled {
                    part_id,
                    input: transition.get("input").cloned().unwrap_or(Value::Null),
                    start: number(transition, &["start"]).unwrap_or(0.0),
                },
                "progress" => Event::ToolProgress { part_id, metadata: transition.get("metadata").cloned().unwrap_or(Value::Null) },
                "success" => Event::ToolSettled {
                    part_id,
                    ok: true,
                    output: string(transition, "output").unwrap_or_default(),
                    printed: None,
                    metadata: transition.get("metadata").cloned(),
                    end: number(transition, &["end"]).unwrap_or(0.0),
                },
                "failed" => Event::ToolSettled {
                    part_id,
                    ok: false,
                    output: string(transition, "error").unwrap_or_default(),
                    printed: string(transition, "output"),
                    metadata: transition.get("metadata").cloned(),
                    end: number(transition, &["end"]).unwrap_or(0.0),
                },
                _ => return None,
            }
        }
        "session.status" => {
            let status = props.get("status")?;
            let kind = status.get("type").and_then(Value::as_str).or_else(|| status.as_str()).unwrap_or("idle");
            Event::Busy(kind != "idle")
        }
        "session.idle" | "session.error" => Event::Busy(false),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_stopped_command_keeps_what_it_printed_and_other_failures_their_error() {
        let stopped = json!({ "interrupted": true, "notice": "The command was stopped." });
        let text = |tool: &str, metadata: &Value, output: Option<&str>| failure_text(tool, metadata, output, "Interrupted");
        assert_eq!(text("shell", &stopped, Some("one\ntwo\n\nThe command was stopped.")), "one\ntwo");
        assert_eq!(text("shell", &stopped, Some("The command was stopped.")), "");
        assert_eq!(text("shell", &stopped, Some("one")), "one");
        assert_eq!(text("shell", &stopped, None), "Interrupted");
        assert_eq!(text("shell", &json!({}), Some("one")), "Interrupted");
        assert_eq!(text("read", &stopped, Some("one")), "Interrupted");
    }

    #[test]
    fn reads_a_tool_part_with_its_change() {
        let part = part_from_json(&json!({
            "id": "prt_1", "messageID": "msg_1", "type": "tool", "callID": "c", "tool": "edit",
            "state": {
                "status": "completed",
                "input": { "filePath": "src/api/retry.ts" },
                "output": "Edit applied.",
                "metadata": { "files": [{ "file": "src/api/retry.ts", "patch": "--- a\n+++ b\n@@ -1,2 +1,2 @@\n-old\n+new\n same\n", "additions": 1, "deletions": 1 }] },
                "time": { "start": 1.0, "end": 2.0 }
            }
        }))
        .expect("a tool part");
        let tool = part.tool.as_ref().expect("a call");
        assert_eq!(tool.status, ToolStatus::Completed);
        assert_eq!(tool.target().as_deref(), Some("src/api/retry.ts"));
        assert_eq!(tool.line_counts(), (1, 1));
        assert_eq!(part.text, "Edit applied.");
    }

    #[test]
    fn a_text_part_without_an_end_is_live() {
        let part = part_from_json(&json!({
            "id": "prt_2", "messageID": "msg_1", "type": "text", "text": "Hel", "time": { "start": 5.0 }
        }))
        .expect("a text part");
        assert!(part.live);
    }

    #[test]
    fn keeps_only_text_deltas() {
        let text = json!({ "type": "message.part.delta", "properties": { "sessionID": "s", "messageID": "m", "partID": "p", "field": "text", "delta": "lo" } });
        let raw = json!({ "type": "message.part.delta", "properties": { "sessionID": "s", "messageID": "m", "partID": "p", "field": "raw", "delta": "{" } });
        assert_eq!(event_from_json(&text), Some(Event::TextDelta { part_id: "p".into(), delta: "lo".into() }));
        assert_eq!(event_from_json(&raw), None);
    }
}
