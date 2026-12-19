use std::collections::HashSet;
use std::path::PathBuf;

use opencode_kit::model::{Assistant, Message, Notice, NoticeKind, OptTimestamp, Part, Parts, ToolPayload, ToolStatus, Transcript};
use serde_json::{Value, json};

use crate::sync::{streamed_text::apply_event, rows::{project_suffix, text}};

fn string<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap()
}

fn history_row(entry: &Value) -> Message {
    let info = &entry["info"];
    let id = string(info, "id").to_owned();
    let parts = entry["parts"].as_array().unwrap();
    match string(info, "role") {
        "user" => Message::User {
            id,
            text: parts.iter().filter_map(|part| part["text"].as_str()).collect::<Vec<_>>().join("\n"),
        },
        "assistant" => Message::Assistant(Assistant {
            id,
            completed: OptTimestamp::some(info["time"]["completed"].as_i64().unwrap_or(1)),
            parts: Parts::from_vec(parts.iter().filter_map(|part| match part["type"].as_str()? {
                "text" => Some(Part::Text { text: part["text"].as_str()?.to_owned(), completed: OptTimestamp::NONE }),
                "reasoning" => Some(Part::Reasoning {
                    text: part["text"].as_str()?.to_owned(),
                    started: part["time"]["start"].as_i64().unwrap_or_default(),
                    completed: OptTimestamp::some(part["time"]["end"].as_i64().unwrap_or_default()),
                }),
                "tool" => {
                    let name = part["tool"].as_str()?;
                    let state = &part["state"];
                    let status = match state["status"].as_str()? {
                        "completed" => ToolStatus::Completed,
                        "error" => ToolStatus::Error,
                        "pending" => ToolStatus::Pending,
                        "running" => ToolStatus::Running,
                        status => panic!("unexpected recorded tool status: {status}"),
                    };
                    Some(Part::tool(part["id"].as_str()?, name, status, Vec::new(),
                        ToolPayload::new(name, state["input"].clone(), state["metadata"].clone())))
                }
                _ => None,
            }).collect()),
            ..Assistant::default()
        }),
        role => Message::Notice(Notice {
            id,
            kind: if role == "idle" { NoticeKind::Idle } else { NoticeKind::Text(role.to_owned()) },
        }),
    }
}

#[test]
#[ignore = "requires the recorded 910-message transcript"]
fn projects_the_live_suffix_of_the_recorded_transcript() {
    let directory = PathBuf::from(std::env::var_os("OPENCHAMBER_NSH_TRANSCRIPT_FIXTURE").unwrap());
    let history: Value = serde_json::from_slice(&std::fs::read(directory.join("session.json")).unwrap()).unwrap();
    let session = string(&history["session"], "id");
    let mut transcript = Transcript {
        session: session.to_owned(),
        messages: history["messages"].as_array().unwrap().iter().map(history_row).collect(),
        ..Transcript::default()
    };
    assert_eq!(transcript.messages.len(), 910);
    let (_, baseline) = project_suffix(&transcript.messages, 0);
    let tool_calls: usize = baseline.iter().map(|row| row.tools.len()).sum();
    assert!(tool_calls >= 500);

    let events = std::fs::read_to_string(directory.join("stream.jsonl")).unwrap();
    let mut known = HashSet::new();
    let mut parts = HashSet::new();
    let mut samples = 0;
    let mut max_rows = 0;
    for line in events.lines() {
        let entry: Value = serde_json::from_str(line).unwrap();
        let event = &entry["event"];
        let delta = &event["properties"];
        if event["type"] != "message.part.delta" || delta["field"] != "text" { continue }
        let message = string(delta, "messageID");
        let part = string(delta, "partID");
        let ordinal = part.rsplit(':').next().unwrap().parse::<usize>().unwrap();
        let now = entry["t"].as_i64().unwrap();
        let mut wire = json!({"sessionID":session,"assistantMessageID":message,"ordinal":ordinal});
        if known.insert(message.to_owned()) {
            assert!(transcript.apply("session.step.started", &wire, now));
        }
        if parts.insert(part.to_owned()) {
            assert!(transcript.apply("session.text.started", &wire, now));
        }
        let previous = transcript.messages.iter().rev().find(|entry| entry.id() == message).map(text).unwrap();
        let chunk = string(delta, "delta");
        wire["delta"] = Value::String(chunk.to_owned());
        let from = transcript.apply_from("session.text.delta", &wire, now).unwrap();
        assert!(from >= baseline.len());
        let (_, suffix) = project_suffix(&transcript.messages, from);
        assert!(text(&transcript.messages[from]).len() >= previous.len() + chunk.len());
        samples += 1;
        max_rows = max_rows.max(suffix.len());
    }
    assert_eq!(samples, 225);
    assert_eq!(max_rows, 1);
    assert_eq!(project_suffix(&transcript.messages[..baseline.len()], 0).1, baseline);
    println!("910 recorded messages, {tool_calls} tool calls, {samples} recorded text deltas, at most {max_rows} projected row per delta");

    let events: Vec<Value> = events.lines().map(|line| serde_json::from_str::<Value>(line).unwrap()).collect();
    let deltas: Vec<_> = events.iter().filter_map(|entry| {
        let event = &entry["event"];
        (event["type"] == "message.part.delta" && event["properties"]["field"] == "text")
            .then_some(&event["properties"])
    }).collect();
    let first = deltas[0];
    let part = &first["partID"];
    let second = deltas[1];
    assert_eq!(&second["partID"], part);
    let whole = events.iter().find_map(|entry| {
        let event = &entry["event"];
        let update = &event["properties"]["part"];
        if event["type"] != "message.part.updated" || &update["id"] != part || update["time"]["end"].is_null() {
            return None;
        }
        update["text"].as_str()
    }).expect("recorded final text for the first streamed part");

    transcript.messages.truncate(baseline.len());
    let mut gap = None;
    let mut wire = json!({"sessionID":session,"assistantMessageID":first["messageID"],"ordinal":0});
    let tail = baseline.len();
    for kind in ["session.step.started", "session.text.started"] {
        assert_eq!(apply_event(&mut transcript, &mut gap, kind, &wire), (Some(tail), false));
    }
    wire["delta"] = first["delta"].clone();
    assert_eq!(apply_event(&mut transcript, &mut gap, "session.text.delta", &wire), (Some(tail), false));
    gap = Some(transcript.open_steps());
    wire["delta"] = second["delta"].clone();
    assert_eq!(apply_event(&mut transcript, &mut gap, "session.text.delta", &wire), (None, false));
    assert_eq!(text(&transcript.messages[tail]), first["delta"].as_str().unwrap());
    wire["text"] = json!(whole);
    assert_eq!(apply_event(&mut transcript, &mut gap, "session.text.ended", &wire), (Some(tail), false));
    assert_eq!(text(&transcript.messages[tail]), whole);
    assert_eq!(project_suffix(&transcript.messages, tail).1.len(), 1);
    println!("A simulated drop suppressed the next recorded delta; the recorded whole part repaired one suffix row");
}
