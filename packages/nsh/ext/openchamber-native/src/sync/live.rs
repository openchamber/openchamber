//! Live transcripts in the transcript store's shapes: opencode-kit's model
//! (`sessions`, `assistant` steps, tool payloads) becomes the `Message` and
//! `Part` records the native transcript rows and part views read. The engine
//! mirrors the suffix a drain changed; the session switch opens a fresh
//! snapshot.

use std::cell::RefCell;
use std::rc::Rc;

use serde_json::Value;
use opencode_kit::model::{self, Message as KitMessage, Part as KitPart, ToolStatus as KitStatus, Transcript as KitTranscript};

use crate::app_window;
use crate::transcript::model::{failure_text, FileData, Message, Part, PartKind, Role, ToolCall, ToolStatus};
use crate::transcript::source::{SessionInfo, Snapshot};
use crate::transcript::terminal_output;
use crate::transcript::store::{LiveUpdate, Slot, apply_live, message_count, mirrors_live_session};

use super::{Place, with_store};

/// The open session's history in the transcript store's model.
pub(crate) fn snapshot() -> Result<Snapshot, String> {
    let (id, title, directory, messages, revert, revert_cut, busy) = with_store(|store| {
        let transcript = store.chat.transcript.as_ref()?;
        Some((
            transcript.session.clone(),
            store.titles.get(&transcript.session).cloned().unwrap_or_default(),
            store.directories.get(&transcript.session).cloned().unwrap_or_else(|| store.chat.project.clone()),
            project(&transcript.messages, 0),
            store.chat.revert.clone(),
            store.chat.revert_cut.clone(),
            working(transcript),
        ))
    })
    .flatten()
    .ok_or("not connected")?;
    if id.is_empty() {
        return Err("no session is open".into());
    }
    Ok(Snapshot { session: SessionInfo { id, title, directory }, messages, revert, revert_cut, busy })
}

/// The history of `place`'s side session (`Data.followSide`) in the transcript
/// store's model.
pub(crate) fn side_snapshot(place: Place) -> Result<Snapshot, String> {
    let (id, title, directory, messages, busy) = with_store(|store| {
        let side = store.chat.side(place)?;
        let id = side.transcript.session.clone();
        Some((
            id.clone(),
            store.titles.get(&id).cloned().unwrap_or_default(),
            store.directories.get(&id).cloned().unwrap_or_else(|| store.chat.project.clone()),
            project(&side.transcript.messages, 0),
            working(&side.transcript),
        ))
    })
    .flatten()
    .ok_or("no side session is followed")?;
    Ok(Snapshot { session: SessionInfo { id, title, directory }, messages, revert: None, revert_cut: None, busy })
}

/// Mirrors the messages from `from` into the transcript store, and its busy
/// state, after the engine applied a drain.
pub(super) fn mirror(from: usize, prepended: bool, streamed: bool) {
    let mirrored = with_store(|store| {
        let transcript = store.chat.transcript.as_ref()?;
        if !mirrors_live_session(Slot::Main, &transcript.session) { return None; }
        let from = if store.chat.revert.is_some() { 0 } else { from.min(closed_step(&transcript.messages).unwrap_or(usize::MAX)).min(transcript.messages.len()) };
        Some((from, project(&transcript.messages, from), working(transcript), store.chat.revert.clone(), store.chat.revert_cut.clone()))
    })
    .flatten();
    if let Some((from, messages, busy, revert, revert_cut)) = mirrored {
        let update = update_of(from, prepended, streamed && revert.is_none(), message_count(Slot::Main) > messages.len() + from);
        apply_live(Slot::Main, messages, busy, update, revert, revert_cut);
    }
}

/// A replacement tells TSX the server's history was read. A new chat's first
/// answer streams in at 0 before its prompt was read, and must not say so.
fn update_of(from: usize, prepended: bool, streamed: bool, shrank: bool) -> LiveUpdate {
    if prepended { LiveUpdate::Prepend }
    else if shrank || (from == 0 && !streamed) { LiveUpdate::Replace }
    else { LiveUpdate::Suffix }
}

/// Whether the session works on its last turn. The engine says so while a
/// step is open; between two steps no step is, and the run goes on until its
/// idle marker.
fn working(transcript: &KitTranscript) -> bool {
    if run_ended(&transcript.messages) { return false; }
    if transcript.busy() { return true; }
    let last = transcript.messages.iter().rev().find(|message| match message {
        KitMessage::Notice(notice) => matches!(notice.kind, model::NoticeKind::Idle),
        _ => true,
    });
    matches!(last, Some(KitMessage::Assistant(step)) if finish(step) == Some("tool-calls"))
}

/// How the step ended: as the server says, else by what it did.
fn finish(step: &model::Assistant) -> Option<&str> {
    let called_tools = step.parts.iter().any(|part| matches!(part, KitPart::Tool(_)));
    step.finish().or_else(|| step_finish(step.completed.is_some(), step.has_error(), called_tools))
}

/// [`mirror`] for the side session in `place`, into the place's store.
pub(super) fn mirror_side(place: Place, from: usize, prepended: bool) {
    let mirrored = with_store(|store| {
        let transcript = &store.chat.side(place)?.transcript;
        if !mirrors_live_session(Slot::Side(place), &transcript.session) { return None; }
        let from = from.min(closed_step(&transcript.messages).unwrap_or(usize::MAX)).min(transcript.messages.len());
        Some((from, project(&transcript.messages, from), working(transcript)))
    })
    .flatten();
    if let Some((from, messages, busy)) = mirrored {
        let update = update_of(from, prepended, false, message_count(Slot::Side(place)) > messages.len() + from);
        apply_live(Slot::Side(place), messages, busy, update, None, None);
    }
    super::publish_side_history(place);
}

fn run_end(messages: &[KitMessage]) -> Option<&str> {
    let mut end = None;
    for message in messages.iter().rev() {
        match message {
            KitMessage::Notice(notice) if matches!(notice.kind, model::NoticeKind::Idle) => { end.get_or_insert(notice.id.as_str()); }
            KitMessage::Notice(_) => {}
            _ => break,
        }
    }
    end
}

fn run_ended(messages: &[KitMessage]) -> bool { run_end(messages).is_some() }

fn closed_step(messages: &[KitMessage]) -> Option<usize> {
    run_end(messages)?;
    let at = messages.iter().rposition(|message| !matches!(message, KitMessage::Notice(_)))?;
    let KitMessage::Assistant(step) = &messages[at] else { return None };
    let open = step.completed.is_none() && !step.has_error();
    let calling = step.parts.iter().any(|part| matches!(part, KitPart::Tool(tool) if matches!(tool.status, KitStatus::Pending | KitStatus::Running)));
    (open || calling).then_some(at)
}

fn project(messages: &[KitMessage], from: usize) -> Vec<(Message, Vec<Part>)> {
    let mut projected: Vec<_> = messages[from..].iter().map(message).collect();
    if let Some((step, parts)) = closed_step(messages).and_then(|at| projected.get_mut(at.checked_sub(from)?)) {
        close_step(step, parts, run_end(messages).and_then(model::synthetic_record).as_deref());
    }
    projected
}

fn close_step(step: &mut Message, parts: &mut [Part], record: Option<&str>) {
    let end: Value = record.and_then(|record| serde_json::from_str(record).ok()).unwrap_or_default();
    let open = step.completed.is_none() && step.error.is_none();
    let succeeded = end["outcome"] == "succeeded";
    if succeeded && !open { return; }
    let at = step.completed.unwrap_or_else(|| end["created"].as_f64().unwrap_or(step.created).max(step.created));
    step.completed = Some(at);
    step.retry = None;
    if open && !succeeded {
        let error = if end["outcome"] == "failed" && end["error"].is_object() { end["error"].clone() }
            else { serde_json::json!({ "type": "aborted", "message": "aborted" }) };
        step.error = Some(error.to_string());
        step.finish = Some("error".to_owned());
    }
    for part in parts {
        if let Some(tool) = part.tool.as_mut().filter(|tool| matches!(tool.status, ToolStatus::Pending | ToolStatus::Running)) {
            tool.status = ToolStatus::Error;
            tool.pending_raw = None;
            part.text = "Interrupted".to_owned();
        }
        part.live = false;
        part.ended = part.ended.or(Some(at));
    }
}

fn message(message: &KitMessage) -> (Message, Vec<Part>) {
    match message {
        KitMessage::User { id, text } => {
            let presentation = model::user_transcript(id);
            let texts: Vec<&str> = if presentation.texts.is_empty() { vec![text] }
                else { presentation.texts.iter().map(String::as_str).collect() };
            let mut parts: Vec<Part> = texts.into_iter().enumerate()
                .map(|(index, text)| text_part(format!("{id}:text:{index}"), id, text, false))
                .collect();
            for (index, attachment) in model::user_files(id).iter().enumerate() {
                parts.push(file_part(format!("{id}:file:{index}"), id, attachment));
            }
            for (index, agent) in presentation.agents.into_iter().enumerate() {
                parts.push(Part { kind: PartKind::Agent, name: Some(agent), ..text_part(format!("{id}:agent:{index}"), id, "", false) });
            }
            (
                Message {
                    id: id.clone(),
                    role: Role::User,
                    prompt_origin: presentation.prompt_origin,
                    scheduled: presentation.scheduled,
                    notice: None,
                    created: model::user_created(id).unwrap_or(0) as f64,
                    completed: None,
                    provider_id: None,
                    model_id: None,
                    variant: None,
                    agent: None,
                    finish: None,
                    error: None,
                    retry: None,
                    parts: parts.iter().map(|part| part.id.clone()).collect(),
                },
                parts,
            )
        }
        KitMessage::Assistant(step) => {
            let live = step.completed.is_none() && !step.has_error();
            let completed = step.completed.get().map(|at| at as f64);
            let finish = finish(step).map(str::to_owned);
            let model = step.model.as_deref();
            let parts = step
                .parts
                .iter()
                .enumerate()
                .map(|(index, part)| {
                    let mut projected = assistant_part(&step.id, index, part, live);
                    if matches!(projected.kind, PartKind::Text | PartKind::Reasoning) {
                        projected.ended = projected.ended.or(completed);
                        if projected.ended.is_some() { projected.live = false; }
                    }
                    projected
                })
                .collect::<Vec<_>>();
            (
                Message {
                    id: step.id.clone(),
                    role: Role::Assistant,
                    prompt_origin: None,
                    scheduled: false,
                    notice: None,
                    created: step.created as f64,
                    completed,
                    provider_id: model.map(|model| model.provider.clone()),
                    model_id: model.map(|model| model.id.clone()),
                    variant: model.map(|model| model.variant.clone()).filter(|variant| !variant.is_empty()),
                    agent: step.agent.as_ref().map(|agent| agent.as_ref().to_owned()),
                    finish,
                    error: step.error().map(|message| {
                        let failure = step.failure();
                        serde_json::json!({
                            "type": failure.map_or("", |error| error.kind.as_str()),
                            "message": message,
                            "response": failure.and_then(|error| error.body.as_deref())
                                .map(|body| serde_json::json!({ "body": body })),
                        }).to_string()
                    }),
                    retry: step.retry().map(|retry| retry_record(&step.id, retry)),
                    parts: parts.iter().map(|part| part.id.clone()).collect(),
                },
                parts,
            )
        }
        KitMessage::Note { id, step, .. } => {
            let running = step.completed.is_none();
            let parts: Vec<Part> = step.parts.iter().enumerate().map(|(index, part)| assistant_part(id, index, part, running)).collect();
            let mut message = other_message(id.clone(), Role::Shell);
            message.created = step.created as f64;
            message.parts = parts.iter().map(|part| part.id.clone()).collect();
            (message, parts)
        }
        KitMessage::Compaction(compaction) => {
            let mut message = other_message(compaction.id.clone(), Role::Notice);
            message.created = compaction.created as f64;
            message.notice = Some(serde_json::json!({
                "role": "compaction",
                "status": match compaction.status {
                    model::CompactionStatus::Completed => "completed",
                    model::CompactionStatus::Failed => "failed",
                    model::CompactionStatus::Running => "running",
                },
                "summary": compaction.summary,
                "error": compaction.error.as_ref().map(|(kind, message)| serde_json::json!({ "type": kind, "message": message })),
            }).to_string());
            (message, Vec::new())
        }
        KitMessage::Notice(notice) => {
            let role = if matches!(notice.kind, model::NoticeKind::Idle) { Role::Idle } else { Role::Notice };
            let mut message = other_message(notice.id.clone(), role);
            message.notice = notice_record(notice);
            (message, Vec::new())
        }
    }
}

#[derive(Clone, Default)]
struct RetryBody(Rc<RefCell<Option<(String, String)>>>);

thread_local! {
    static RETRY_BODY: RetryBody = RetryBody::default();
}

fn retry_body() -> RetryBody {
    app_window::own(|| RETRY_BODY.with(Clone::clone), RetryBody::default)
}

pub(super) fn note_retry_body(data: &Value) {
    let body = data["assistantMessageID"].as_str().zip(data.pointer("/error/response/body").and_then(Value::as_str));
    *retry_body().0.borrow_mut() = body.map(|(id, body)| (id.to_owned(), body.to_owned()));
}

pub(super) fn forget_retry_body() {
    *retry_body().0.borrow_mut() = None;
}

fn retry_record(id: &str, retry: &model::Retry) -> String {
    let body = retry_body().0.borrow().as_ref().filter(|(of, _)| of == id).map(|(_, body)| serde_json::json!({ "body": body }));
    serde_json::json!({
        "attempt": retry.attempt,
        "at": retry.at,
        "error": { "type": "", "message": retry.message, "response": body },
    }).to_string()
}

/// The server's message behind a notice. A transcript drawn from the saved
/// copy has only what opencode-kit kept of it: enough to place a subagent's
/// or a command's report, without its text.
fn notice_record(notice: &model::Notice) -> Option<String> {
    if let Some(record) = model::synthetic_record(&notice.id) { return Some(record.to_string()); }
    let model::NoticeKind::Finished(finished) = &notice.kind else { return None };
    let state = match finished.outcome {
        model::Outcome::Completed => "completed",
        model::Outcome::Error => "error",
        model::Outcome::Cancelled => "cancelled",
    };
    let metadata = if finished.subagent {
        serde_json::json!({ "source": "subagent", "childID": finished.child, "agent": finished.agent, "state": state })
    } else {
        serde_json::json!({ "source": "shell", "shellID": finished.shell, "state": state })
    };
    Some(serde_json::json!({ "role": "synthetic", "text": "", "description": finished.data, "metadata": metadata }).to_string())
}

fn other_message(id: String, role: Role) -> Message {
    Message {
        id,
        role,
        prompt_origin: None,
        scheduled: false,
        notice: None,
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
            url: attachment.media.clone().filter(|media| media.starts_with("file:")),
        }),
    }
}

fn assistant_part(message_id: &str, index: usize, part: &KitPart, live: bool) -> Part {
    match part {
        KitPart::Text { text, completed } => {
            let ended = completed.get().map(|at| at as f64);
            let mut part = text_part(format!("{message_id}:text:{index}"), message_id, text, live && ended.is_none());
            part.ended = ended;
            part
        }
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
            let summary = tool.payload.summary();
            let text = match status {
                ToolStatus::Pending => tool.pending_raw.as_deref().map_or_else(String::new, |raw| raw.to_owned()),
                ToolStatus::Error => failure_text(
                    &tool.name, &tool.payload.metadata(), tool.payload.output(&tool.status), summary.error().unwrap_or_default(),
                ),
                ToolStatus::Completed if tool.name.as_ref() == "shell" => {
                    terminal_output::render(tool.payload.output(&tool.status).unwrap_or_default()).into_owned()
                }
                _ => tool.payload.output(&tool.status).unwrap_or_default().to_owned(),
            };
            Part {
                id: tool.id.to_string(),
                message_id: message_id.to_owned(),
                kind: PartKind::Tool,
                text,
                live: matches!(tool.status, KitStatus::Pending | KitStatus::Running),
                started: summary.started_at().map(|at| at as f64),
                ended: summary.ended_at().map(|at| at as f64),
                tool: Some(ToolCall {
                    call_id: tool.id.to_string(),
                    name: tool.name.to_string(),
                    status,
                    input: tool.payload.input(),
                    pending_raw: tool.pending_raw.as_deref().cloned(),
                    metadata: tool.payload.metadata(),
                }),
                name: None,
                file: None,
            }
        }
    }
}

/// A completed step's `finish` as OpenCode's message records give it:
/// `tool-calls` for a step that called tools (the turn goes on with
/// another step), `stop` for one that ended the turn. Fall back to the
/// step's parts when the server did not send a finish reason. The rows read it: an
/// answer and its footer only follow a step that stopped, and a turn a
/// prompt cut into between steps keeps its work in view
/// (`carryingTurn` in `src/chat/rows.ts`).
fn step_finish(completed: bool, failed: bool, called_tools: bool) -> Option<&'static str> {
    match (completed, failed, called_tools) {
        (false, _, _) => None,
        (true, true, _) => Some("error"),
        (true, false, true) => Some("tool-calls"),
        (true, false, false) => Some("stop"),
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

#[cfg(test)]
mod tests {
    use super::{LiveUpdate, ToolStatus, assistant_part, message, model, project, run_ended, step_finish, update_of, working};
    use opencode_kit::model::{Message, Transcript, parse_wire_page, preview};
    use serde_json::{Value, json};

    #[test]
    fn only_a_read_or_a_shorter_history_replaces_what_is_shown() {
        assert_eq!(update_of(0, false, true, false), LiveUpdate::Suffix);
        assert_eq!(update_of(0, false, false, false), LiveUpdate::Replace);
        assert_eq!(update_of(0, false, true, true), LiveUpdate::Replace);
        assert_eq!(update_of(3, false, true, false), LiveUpdate::Suffix);
        assert_eq!(update_of(0, true, false, false), LiveUpdate::Prepend);
    }

    #[test]
    fn the_session_works_between_two_steps_until_its_run_ends() {
        let step = |id: &str, finish: &str| json!({"id": id, "type": "assistant", "time": {"created": 1, "completed": 2}, "finish": finish,
            "content": [{"id": format!("{id}_call"), "type": "tool", "name": "read", "time": {"created": 1, "completed": 2},
                "state": {"status": "completed", "input": {}, "content": []}}]});
        let mut transcript = Transcript { session: "s".into(), ..Transcript::default() };
        transcript.merge(vec![model::parse_message(&step("msg_1", "tool-calls")).unwrap()]);
        assert!(!transcript.busy());
        assert!(working(&transcript));
        transcript.apply_from("session.execution.interrupted", &json!({"sessionID": "s", "eventID": "evt_9"}), 3);
        assert!(!working(&transcript));

        let mut answered = Transcript { session: "s".into(), ..Transcript::default() };
        answered.merge(vec![model::parse_message(&step("msg_2", "stop")).unwrap()]);
        assert!(!working(&answered));
    }

    #[test]
    fn a_page_read_mid_reply_neither_repeats_nor_drops_streamed_text() {
        let cases: [(&str, &str, &str, &[&str], &str); 4] = [
            ("msg_page_behind", "abc", "ab", &["c"], "abcc"),
            ("msg_page_equal", "ha", "ha", &["ha"], "haha"),
            ("msg_page_ahead", "ab", "abcd", &["c", "d", "d"], "abcdd"),
            ("msg_page_inside", "ab", "abc", &["cd", "e"], "abcde"),
        ];
        for (id, streamed, snapshot, deltas, expected) in cases {
            let mut transcript = Transcript { session: "s".into(), ..Transcript::default() };
            let event = |delta| json!({"assistantMessageID": id, "sessionID": "s", "ordinal": 0, "delta": delta});
            transcript.apply_from("session.step.started", &event(""), 1);
            transcript.apply_from("session.text.started", &event(""), 2);
            transcript.apply_from("session.text.delta", &event(streamed), 3);
            let page = json!({"id":id,"type":"assistant","time":{"created":1},"content":[{"type":"text","text":snapshot}]});
            transcript.merge(vec![model::parse_message(&page).unwrap()]);
            for (at, delta) in deltas.iter().enumerate() {
                transcript.apply_from("session.text.delta", &event(delta), 4 + at as i64);
            }
            let (_, parts) = message(&transcript.messages[0]);
            assert_eq!(parts[0].text, expected, "{id}");
        }
    }

    #[test]
    fn a_run_that_ended_closes_the_step_it_left_open() {
        let step = json!({"id":"msg_left_open","type":"assistant","time":{"created":10},"content":[
            {"type":"text","text":"Half an ans"},
            {"type":"tool","id":"call_left_open","name":"shell","state":{"status":"running","input":{"command":"sleep 9"}}}
        ]});
        let cases = [
            (json!({"id":"msg_stop","type":"idle","outcome":"interrupted","time":{"created":30}}), Some("aborted")),
            (json!({"id":"msg_fail","type":"idle","outcome":"failed","error":{"type":"provider","message":"No credit"},"time":{"created":30}}), Some("No credit")),
            (json!({"id":"msg_done","type":"idle","outcome":"succeeded","time":{"created":30}}), None),
        ];
        for (idle, error) in cases {
            let raw = serde_json::to_vec(&json!({"data":[step, idle]})).unwrap();
            let messages = parse_wire_page(&raw).unwrap().messages;
            assert!(run_ended(&messages));
            let projected = project(&messages, 0);
            let (closed, parts) = &projected[0];
            assert_eq!(closed.completed, Some(30.0));
            let shown = closed.error.as_deref().map(|text| serde_json::from_str::<Value>(text).unwrap()["message"].as_str().unwrap().to_owned());
            assert_eq!(shown.as_deref(), error);
            assert!(parts.iter().all(|part| !part.live));
            assert_eq!(parts[1].tool.as_ref().unwrap().status, ToolStatus::Error);
            assert_eq!(parts[1].text, "Interrupted");
        }
        let ended = json!({"id":"msg_ended_calling","type":"assistant","time":{"created":10,"completed":20},"content":[
            {"type":"tool","id":"call_ended_calling","name":"shell","state":{"status":"running","input":{"command":"sleep 9"}}}
        ]});
        let raw = serde_json::to_vec(&json!({"data":[ended, {"id":"msg_stop_calling","type":"idle","outcome":"interrupted","time":{"created":30}}]})).unwrap();
        let projected = project(&parse_wire_page(&raw).unwrap().messages, 0);
        assert_eq!((projected[0].0.completed, projected[0].0.error.as_deref()), (Some(20.0), None));
        assert_eq!(projected[0].1[0].tool.as_ref().unwrap().status, ToolStatus::Error);
        let raw = serde_json::to_vec(&json!({"data":[step]})).unwrap();
        let open = parse_wire_page(&raw).unwrap().messages;
        assert!(!run_ended(&open));
        assert_eq!(project(&open, 0)[0].0.completed, None);
    }

    #[test]
    fn history_keeps_pending_tool_input_and_finalizes_text_at_step_end() {
        let raw = serde_json::to_vec(&json!({"data":[{
            "id":"msg_history_raw", "type":"assistant", "time":{"created":1,"completed":20},
            "content":[ {"type":"tool", "id":"call_raw", "name":"read", "state":{"status":"pending","input":"prefix"}},
                        {"type":"text", "text":"{\"subject\":\"Final card\"}"} ]
        }]})).unwrap();
        let page = parse_wire_page(&raw).unwrap();
        let (_, parts) = message(&page.messages[0]);
        assert_eq!(parts[0].tool.as_ref().unwrap().pending_raw.as_deref(), Some("prefix"));
        assert_eq!(parts[0].text, "prefix");
        assert_eq!(parts[1].ended, Some(20.0));
        assert!(!parts[1].live);
    }

    #[test]
    fn wire_transcript_preserves_prompt_parts_and_report_bodies() {
        let raw = serde_json::to_vec(&json!({ "data": [
            { "id": "msg_multipart", "type": "user", "text": "First\n\nSecond", "time": { "created": 1 },
                "parts": [{ "type": "text", "text": "First" }, { "type": "text", "text": "Second" }],
                "metadata": { "openchamber": { "promptedBy": { "sessionID": "ses_origin" } } } },
            { "id": "msg_flow", "type": "synthetic", "text": "<openchamber-workflow>Finished workflow</openchamber-workflow>", "time": { "created": 2 },
                "metadata": { "source": "openchamber-workflow", "runId": "run", "name": "Fixture", "state": "completed" } },
            { "id": "msg_share", "type": "synthetic", "text": "<openchamber-share-answer>Share answer</openchamber-share-answer>", "time": { "created": 3 },
                "metadata": { "source": "openchamber-share-answer", "callId": "share", "recipientId": "reader", "label": "Fixture" } }
        ] })).unwrap();
        let messages = parse_wire_page(&raw).unwrap().messages;
        assert_eq!(messages.len(), 3);
        let (prompt, parts) = message(&messages[0]);
        assert_eq!(prompt.prompt_origin.as_ref().map(|origin| origin.0.as_str()), Some("ses_origin"));
        assert_eq!(parts.iter().map(|part| part.text.as_str()).collect::<Vec<_>>(), ["First", "Second"]);
        for (item, source) in messages[1..].iter().zip(["openchamber-workflow", "openchamber-share-answer"]) {
            let (row, parts) = message(item);
            assert_eq!(row.role, crate::transcript::model::Role::Notice);
            let record: Value = serde_json::from_str(row.notice.as_deref().unwrap()).unwrap();
            assert_eq!(record["metadata"]["source"], source);
            assert!(record["text"].as_str().unwrap().starts_with("<openchamber-"));
            assert!(parts.is_empty());
        }
    }

    #[test]
    fn a_prompt_sent_by_a_schedule_keeps_that_through_the_wire_transcript() {
        let raw = serde_json::to_vec(&json!({ "data": [
            { "id": "msg_schedule_yes", "type": "user", "text": "Check the build", "time": { "created": 1 },
                "metadata": { "schedule": { "id": "sch_1", "run": 1 } } },
            { "id": "msg_schedule_blank", "type": "user", "text": "Blank", "time": { "created": 2 }, "metadata": { "schedule": { "id": " " } } },
            { "id": "msg_schedule_none", "type": "user", "text": "Mine", "time": { "created": 3 } }
        ] })).unwrap();
        let page = parse_wire_page(&raw).unwrap();
        let scheduled: Vec<bool> = page.messages.iter().map(|item| message(item).0.scheduled).collect();
        assert_eq!(scheduled, [true, false, false]);
    }

    #[test]
    fn a_failed_step_keeps_its_provider_response_in_the_transcript() {
        let step = model::parse_message(&json!({
            "id": "msg_failed", "type": "assistant", "time": { "created": 1, "completed": 2 },
            "error": { "type": "APIError", "message": "Fixture credentials were rejected.",
                "response": { "body": "{\"error\":\"fixture\"}" } },
        })).unwrap();
        let (shell, parts) = message(&step);
        assert!(parts.is_empty());
        assert_eq!(shell.finish.as_deref(), Some("error"));
        let error: Value = serde_json::from_str(&shell.error.unwrap()).unwrap();
        assert_eq!(error["type"], "APIError");
        assert_eq!(error["response"]["body"], "{\"error\":\"fixture\"}");
    }

    fn tool_times(message: &Message) -> (Option<f64>, Option<f64>) {
        let Message::Assistant(step) = message else { panic!("expected an assistant step") };
        let tool = assistant_part(&step.id, 0, step.parts.iter().next().unwrap(), false);
        (tool.started, tool.ended)
    }

    #[test]
    fn shell_tool_timing_agrees_between_live_and_history() {
        let start = 1_800_000_000_123i64;
        let end = start + 1_238;
        for (terminal, status, expected_start, expected_end) in [
            ("session.tool.success", "completed", Some(start), Some(end)),
            ("session.tool.failed", "error", Some(start), Some(end)),
            ("session.tool.failed", "error", None, Some(end)),
            ("session.tool.success", "completed", Some(start), None),
        ] {
            let mut transcript = Transcript { session: "s".into(), ..Transcript::default() };
            let event = |time| json!({
                "sessionID": "s", "assistantMessageID": "a", "id": "shell-call", "name": "shell",
                "eventCreated": time, "content": [{"type": "text", "text": "done"}],
            });
            transcript.apply_from("session.step.started", &event(None), 17);
            transcript.apply_from("session.tool.input.started", &event(None), 18);
            transcript.apply_from("session.tool.called", &event(expected_start), 19);
            transcript.apply_from("session.tool.progress", &json!({
                "sessionID": "s", "assistantMessageID": "a", "id": "shell-call", "metadata": {"output": "running"}
            }), 20);
            assert_eq!(tool_times(&transcript.messages[0]), (expected_start.map(|at| at as f64), None));
            transcript.apply_from(terminal, &event(expected_end), 21);

            let mut time = json!({"created": start - 200});
            if let Some(at) = expected_start { time["ran"] = json!(at); }
            if let Some(at) = expected_end { time["completed"] = json!(at); }
            let raw = json!({"data": [{
                "id": "a", "type": "assistant", "time": {"created": start - 300},
                "content": [{"id": "shell-call", "type": "tool", "name": "shell", "time": time,
                    "state": {"status": status, "input": {}, "content": [{"type": "text", "text": "done"}]}}]
            }]}).to_string();
            let history = parse_wire_page(raw.as_bytes()).unwrap().messages;
            let cached = preview::decode(&preview::encode(&history)).unwrap();
            let expected = (expected_start.map(|at| at as f64), expected_end.map(|at| at as f64));
            assert_eq!(tool_times(&transcript.messages[0]), expected);
            assert_eq!(tool_times(&history[0]), expected);
            assert_eq!(tool_times(&cached[0]), expected);
        }
    }

    #[test]
    fn a_page_read_keeps_what_a_running_command_reported() {
        for status in ["running", "pending"] {
            let mut transcript = Transcript { session: "s".into(), ..Transcript::default() };
            let event = |metadata: Value| json!({
                "sessionID": "s", "assistantMessageID": "a", "id": "call", "name": "shell", "eventCreated": 20, "input": {"command": "x"}, "metadata": metadata,
            });
            for ty in ["session.step.started", "session.tool.input.started", "session.tool.called"] {
                transcript.apply_from(ty, &event(Value::Null), 20);
            }
            transcript.apply_from("session.tool.progress", &event(json!({"shellID": "sh_1", "output": "so far"})), 21);
            let page = json!({"data": [{
                "id": "a", "type": "assistant", "time": {"created": 10},
                "content": [{"id": "call", "type": "tool", "name": "shell", "time": {"created": 15, "ran": 20}, "state": {"status": status, "input": {"command": "x"}}}],
            }]}).to_string();
            transcript.merge(parse_wire_page(page.as_bytes()).unwrap().messages);
            let (_, parts) = message(&transcript.messages[0]);
            let tool = parts[0].tool.as_ref().unwrap();
            assert_eq!(tool.status.name(), "running");
            assert_eq!((&tool.metadata["shellID"], &tool.metadata["output"]), (&json!("sh_1"), &json!("so far")));
            assert_eq!(parts[0].started, Some(20.0));
        }
    }

    #[test]
    fn a_step_that_called_tools_ends_between_steps() {
        assert_eq!(step_finish(true, false, true), Some("tool-calls"));
        assert_eq!(step_finish(true, false, false), Some("stop"));
        assert_eq!(step_finish(true, true, true), Some("error"));
        assert_eq!(step_finish(false, false, true), None);
        assert_eq!(step_finish(false, true, false), None);
    }
}
