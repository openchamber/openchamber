//! Where a transcript's data comes from. The store reads one
//! [`TranscriptSource`]; the recorded fixtures are one, the live data layer
//! (OpenCode through the OpenChamber server) is the next.

use std::{borrow::Cow, fs, path::PathBuf, rc::Rc, time::Duration};

use nsh_core::prelude::*;
use serde_json::Value;

use super::model::{Event, Message, Part, event_from_json, message_from_json, part_from_json};

/// The session a transcript shows.
#[derive(Debug, Clone, PartialEq)]
pub struct SessionInfo {
    pub id: String,
    pub title: String,
    pub directory: String,
}

/// A session's messages and their parts, as they stand.
#[derive(Debug, Clone, PartialEq)]
pub struct Snapshot {
    pub session: SessionInfo,
    pub messages: Vec<(Message, Vec<Part>)>,
    pub revert: Option<String>,
    pub revert_cut: Option<String>,
    /// Whether the session works now.
    pub busy: bool,
}

/// Delivers changes until dropped.
pub struct Following(Option<Spawned<()>>);

impl Following {
    /// A source with nothing more to deliver.
    pub fn idle() -> Self {
        Following(None)
    }
}

impl Drop for Following {
    fn drop(&mut self) {
        if let Some(task) = self.0.take() {
            task.cancel();
        }
    }
}

/// A transcript's data: what it holds now, then each change as it happens.
pub trait TranscriptSource {
    fn mirrors_live_session(&self) -> bool { false }

    /// The session and its history.
    fn load(&self) -> Result<Snapshot, String>;
    /// Starts handing changes to `sink`, in order, a batch at a time; the
    /// returned handle stops it when dropped. Runs on the engine thread.
    fn follow(&self, sink: Rc<dyn Fn(Vec<Event>)>) -> Following;
}

/// The live session open in the data layer. Its changes are mirrored into the
/// store by the engine, so following it has nothing more to deliver.
pub struct LiveSource;

impl TranscriptSource for LiveSource {
    fn mirrors_live_session(&self) -> bool { true }

    fn load(&self) -> Result<Snapshot, String> {
        crate::sync::live::snapshot()
    }

    fn follow(&self, _sink: Rc<dyn Fn(Vec<Event>)>) -> Following {
        Following::idle()
    }
}

/// The side session the data layer follows in a place beside the open one
/// (`Data.followSide`), mirrored into the place's store by the engine.
pub struct SideSource(pub(crate) crate::sync::Place);

impl TranscriptSource for SideSource {
    fn mirrors_live_session(&self) -> bool { true }

    fn load(&self) -> Result<Snapshot, String> {
        crate::sync::live::side_snapshot(self.0)
    }

    fn follow(&self, _sink: Rc<dyn Fn(Vec<Event>)>) -> Following {
        Following::idle()
    }
}

/// The recorded fixtures (`tools/record-transcript`): `session.json` is the
/// history, `stream.jsonl` a recorded turn replayed at its recorded pace.
pub struct FixtureSource {
    dir: Option<PathBuf>,
    /// Replay speed: 1 is as recorded.
    pub speed: f64,
    /// When set, each text delta longer than this many characters is cut
    /// into pieces of it, spread at 300 characters a second from the
    /// delta's time (`$OPENCHAMBER_NSH_DELTA_CHARS`): the cadence of a
    /// provider whose deltas OpenCode passes on one chunk at a time.
    pub split: Option<usize>,
}

impl FixtureSource {
    pub fn new(dir: Option<PathBuf>) -> Self {
        let split = std::env::var("OPENCHAMBER_NSH_DELTA_CHARS").ok().and_then(|value| value.parse().ok()).filter(|&n| n > 0);
        FixtureSource { dir, speed: 1.0, split }
    }

    fn read(&self, name: &str, bundled: &'static str) -> Result<Cow<'static, str>, String> {
        let Some(dir) = &self.dir else { return Ok(Cow::Borrowed(bundled)) };
        let path = dir.join(name);
        fs::read_to_string(&path).map(Cow::Owned).map_err(|error| format!("{}: {error}", path.display()))
    }

    fn stream(&self) -> Result<Vec<(f64, Event)>, String> {
        let text = self.read("stream.jsonl", include_str!("../../../../tests/fixtures/transcript-small/stream.jsonl"))?;
        let mut events = Vec::new();
        for line in text.lines().filter(|line| !line.trim().is_empty()) {
            let entry: Value = serde_json::from_str(line).map_err(|error| format!("stream.jsonl: {error}"))?;
            let t = entry.get("t").and_then(Value::as_f64).unwrap_or(0.0);
            if let Some(event) = entry.get("event").and_then(event_from_json) {
                events.push((t, event));
            }
        }
        Ok(match self.split {
            Some(size) => split_deltas(events, size),
            None => events,
        })
    }
}

/// `events` with each text delta cut into pieces of `size` characters,
/// 1/300 s per character apart, none later than the next event.
fn split_deltas(events: Vec<(f64, Event)>, size: usize) -> Vec<(f64, Event)> {
    let mut out = Vec::with_capacity(events.len() * 4);
    for (at, (t, event)) in events.iter().enumerate() {
        let next = events.get(at + 1).map_or(f64::INFINITY, |(next, _)| *next);
        match event {
            Event::TextDelta { part_id, delta } if delta.chars().count() > size => {
                let chars: Vec<char> = delta.chars().collect();
                for (index, piece) in chars.chunks(size).enumerate() {
                    let when = (t + index as f64 * size as f64 * 1000.0 / 300.0).min(next);
                    out.push((when, Event::TextDelta { part_id: part_id.clone(), delta: piece.iter().collect() }));
                }
            }
            _ => out.push((*t, event.clone())),
        }
    }
    out
}

/// A snapshot from the `{ session, messages: [{ info, parts }] }` JSON.
pub fn snapshot_from_json(value: &Value) -> Result<Snapshot, String> {
    let session = value.get("session").ok_or("no session")?;
    let field = |key: &str| session.get(key).and_then(Value::as_str).unwrap_or_default().to_owned();
    let mut messages = Vec::new();
    for entry in value.get("messages").and_then(Value::as_array).ok_or("no messages")? {
        let Some(message) = entry.get("info").and_then(message_from_json) else { continue };
        let parts = entry
            .get("parts")
            .and_then(Value::as_array)
            .map(|parts| parts.iter().filter_map(part_from_json).collect())
            .unwrap_or_default();
        messages.push((message, parts));
    }
    Ok(Snapshot {
        session: SessionInfo { id: field("id"), title: field("title"), directory: field("directory") },
        messages,
        revert: session.pointer("/revert/messageID").and_then(Value::as_str).map(str::to_owned),
        revert_cut: None,
        busy: false,
    })
}

impl TranscriptSource for FixtureSource {
    fn load(&self) -> Result<Snapshot, String> {
        let text = self.read("session.json", include_str!("../../../../tests/fixtures/transcript-small/session.json"))?;
        let value: Value = serde_json::from_str(&text).map_err(|error| format!("session.json: {error}"))?;
        snapshot_from_json(&value)
    }

    fn follow(&self, sink: Rc<dyn Fn(Vec<Event>)>) -> Following {
        let events = match self.stream() {
            Ok(events) => events,
            Err(error) => {
                eprintln!("transcript fixture stream: {error}");
                return Following::idle();
            }
        };
        let speed = if self.speed > 0.0 { self.speed } else { 1.0 };
        let task = spawn(async move {
            let started = std::time::Instant::now();
            let mut at = 0;
            while at < events.len() {
                let due = events[at].0 / speed;
                let now = started.elapsed().as_secs_f64() * 1000.0;
                if due > now {
                    timer(Duration::from_secs_f64((due - now) / 1000.0)).await;
                }
                let now = started.elapsed().as_secs_f64() * 1000.0;
                let mut batch = Vec::new();
                while at < events.len() && events[at].0 / speed <= now {
                    batch.push(events[at].1.clone());
                    at += 1;
                }
                sink(batch);
            }
        });
        Following(Some(task))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_a_delta_into_paced_pieces_before_the_next_event() {
        let events = vec![
            (0.0, Event::TextDelta { part_id: "p".into(), delta: "abcdefghij".into() }),
            (20.0, Event::Busy(false)),
        ];
        let split = split_deltas(events, 4);
        let pieces: Vec<(f64, String)> = split
            .iter()
            .filter_map(|(t, event)| match event {
                Event::TextDelta { delta, .. } => Some((*t, delta.clone())),
                _ => None,
            })
            .collect();
        assert_eq!(pieces.iter().map(|(_, d)| d.as_str()).collect::<String>(), "abcdefghij");
        assert_eq!(pieces.len(), 3);
        assert!(pieces[1].0 > 13.0 && pieces[1].0 < 14.0);
        assert_eq!(pieces[2].0, 20.0);
    }
}
