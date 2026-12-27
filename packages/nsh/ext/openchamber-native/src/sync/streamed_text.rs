//! Joins the text streamed while a history read is out to the text that read returns.

use std::collections::{HashMap, HashSet};

use nsh_core::time::Instant;
use serde_json::Value;

use super::{KitTranscript, Message, Place, Side, Store, model, now_ms};

type PartKey = (String, usize);

#[derive(Clone, Default)]
pub(super) struct StreamedText {
    epoch: u64,
    parts: HashMap<PartKey, Heard>,
    /// Steps whose end the stream told: a page that still has one open was read before it.
    ended: HashSet<String>,
    /// Steps that ended, or finished a call, while no history had them yet.
    missed: HashSet<String>,
    reread: bool,
}

#[derive(Clone, Default)]
struct Heard {
    text: String,
    ends: Vec<usize>,
    from_start: bool,
    joined: bool,
    landed: bool,
    snapshot: Option<String>,
}

enum Step {
    Pass,
    Append,
    Extend,
    Show(String),
    Hold,
}

const UNALIGNED_OVERLAP: usize = 12;

impl Heard {
    fn push(&mut self, delta: &str) {
        self.text.push_str(delta);
        self.ends.push(self.text.len());
    }

    // external: OpenCode's deltas carry no offset, and a message read returns the text published so far.
    fn join(&self) -> Option<String> {
        let snapshot = self.snapshot.as_deref()?;
        if self.from_start {
            return (!snapshot.starts_with(&self.text)).then(|| self.text.clone());
        }
        if self.text.is_empty() { return None; }
        let (shown, heard) = (snapshot.as_bytes(), self.text.as_bytes());
        let mut overlap = 0;
        for at in 0..shown.len() {
            let rest = &shown[at..];
            if rest.len() > heard.len() {
                if rest.starts_with(heard) { return None; }
            } else if heard.starts_with(rest) && (rest.len() >= UNALIGNED_OVERLAP || self.ends.contains(&rest.len())) {
                overlap = rest.len();
                break;
            }
        }
        Some(format!("{snapshot}{}", &self.text[overlap..]))
    }

    fn settle(&mut self) -> Option<String> {
        let full = self.join()?;
        self.joined = true;
        self.snapshot = None;
        Some(full)
    }
}

fn open_step(message: &Message) -> Option<&model::Assistant> {
    match message {
        Message::Assistant(step) if step.completed.is_none() && !step.has_error() => Some(step),
        _ => None,
    }
}

fn text_index(step: &model::Assistant, ordinal: usize) -> Option<usize> {
    step.parts.iter().enumerate().filter(|(_, part)| matches!(part, model::Part::Text { .. })).nth(ordinal).map(|(index, _)| index)
}

fn edit_text(step: &mut model::Assistant, ordinal: usize, change: impl FnOnce(&mut String)) {
    let Some(index) = text_index(step, ordinal) else { return };
    step.parts.update(index, |part| if let model::Part::Text { text, .. } = part { change(text); });
}

fn find(transcript: &KitTranscript, id: &str) -> Option<usize> {
    transcript.messages.iter().rposition(|message| matches!(message, Message::Assistant(step) if step.id == id))
}

fn text_at(transcript: &KitTranscript, at: usize, ordinal: usize) -> Option<(&str, bool)> {
    let Message::Assistant(step) = &transcript.messages[at] else { return None };
    match step.parts.get(text_index(step, ordinal)?)? {
        model::Part::Text { text, completed } => Some((text, completed.get().is_some())),
        _ => None,
    }
}

impl StreamedText {
    pub(super) fn epoch(&self) -> u64 { self.epoch }

    pub(super) fn restart(&mut self) {
        self.epoch += 1;
        self.parts.clear();
        self.ended.clear();
        self.missed.clear();
    }

    pub(super) fn take_reread(&mut self) -> bool { std::mem::take(&mut self.reread) }

    pub(super) fn follow(
        &mut self,
        transcript: &mut KitTranscript,
        gapped: &mut Option<HashSet<String>>,
        ready: bool,
        ty: &str,
        data: &Value,
    ) -> (Option<usize>, bool) {
        if data["sessionID"].as_str() != Some(transcript.session.as_str()) { return (None, false); }
        match self.hear(transcript, ready, ty, data) {
            Step::Pass => apply_event(transcript, gapped, ty, data),
            Step::Append => (transcript.apply_from(ty, data, event_time(data)), false),
            Step::Extend => (edit(transcript, data, |text| text.push_str(data["delta"].as_str().unwrap_or_default())), false),
            Step::Show(next) => (edit(transcript, data, |text| *text = next), false),
            Step::Hold => (None, false),
        }
    }

    fn hear(&mut self, transcript: &KitTranscript, ready: bool, ty: &str, data: &Value) -> Step {
        let Some(id) = data["assistantMessageID"].as_str() else { return Step::Pass };
        match ty {
            "session.step.started" => {
                self.ended.remove(id);
                self.missed.remove(id);
            }
            "session.step.ended" | "session.step.failed" | "session.tool.success" | "session.tool.failed" if find(transcript, id).is_none() => {
                self.missed.insert(id.to_owned());
            }
            "session.step.ended" | "session.step.failed" => {
                self.ended.insert(id.to_owned());
            }
            _ => {}
        }
        if matches!(ty, "session.step.started" | "session.step.ended" | "session.step.failed") {
            self.parts.retain(|(message, _), _| message != id);
            return Step::Pass;
        }
        let Some(ordinal) = data["ordinal"].as_u64().and_then(|ordinal| usize::try_from(ordinal).ok()) else { return Step::Pass };
        let shown = find(transcript, id).and_then(|at| text_at(transcript, at, ordinal));
        let key = (id.to_owned(), ordinal);
        match ty {
            "session.text.started" => {
                if shown.is_none_or(|(text, _)| text.is_empty()) {
                    self.parts.insert(key, Heard { from_start: true, joined: true, ..Heard::default() });
                }
                Step::Pass
            }
            "session.text.ended" => {
                if let Some(text) = data["text"].as_str() {
                    self.parts.insert(key, Heard { text: text.to_owned(), from_start: true, joined: true, ..Heard::default() });
                }
                Step::Pass
            }
            "session.text.delta" => {
                let heard = self.parts.entry(key).or_default();
                heard.push(data["delta"].as_str().unwrap_or_default());
                let Some((_, ended)) = shown else { return if ready { Step::Pass } else { Step::Hold } };
                if ended { return Step::Pass; }
                if heard.snapshot.is_some() { return heard.settle().map_or(Step::Hold, Step::Show); }
                if heard.joined && heard.landed { Step::Extend } else if heard.joined { Step::Append } else if ready { Step::Pass } else { Step::Hold }
            }
            _ => Step::Pass,
        }
    }

    pub(super) fn land(
        &mut self,
        transcript: &mut KitTranscript,
        gapped: &mut Option<HashSet<String>>,
        ready: bool,
        epoch: u64,
        messages: &mut [Message],
    ) {
        for message in messages.iter_mut() {
            let Some(step) = open_step(message) else { continue };
            let id = step.id.clone();
            if epoch != self.epoch {
                gapped.get_or_insert_with(HashSet::new).insert(id);
                self.reread = true;
                continue;
            }
            if self.ended.contains(&id)
                && let Some(Message::Assistant(local)) = find(transcript, &id).map(|at| &transcript.messages[at])
                && (local.completed.is_some() || local.has_error())
            {
                *message = Message::Assistant(local.clone());
                continue;
            }
            if self.missed.remove(&id) { self.reread = true; }
            let Some(ordinal) = step.parts.iter().filter(|part| matches!(part, model::Part::Text { .. })).count().checked_sub(1) else { continue };
            let Some(model::Part::Text { text, completed }) = text_index(step, ordinal).and_then(|index| step.parts.get(index)) else { continue };
            if completed.get().is_some() { continue; }
            let at = find(transcript, &id);
            let shown = at.and_then(|at| text_at(transcript, at, ordinal));
            if shown.is_some_and(|(_, ended)| ended) { continue; }
            let held_back = gapped.as_ref().is_some_and(|steps| steps.contains(&id));
            let heard = self.parts.entry((id, ordinal)).or_default();
            if shown.is_some() && !heard.landed && (heard.joined || ready && !held_back) { continue; }
            heard.joined = false;
            heard.landed = true;
            heard.snapshot = Some(text.clone());
            let Some(full) = heard.settle().or_else(|| heard.snapshot.clone()) else { continue };
            if let Message::Assistant(step) = message { edit_text(step, ordinal, |text| full.clone_into(text)); }
            if let Some(Message::Assistant(step)) = at.and_then(|at| transcript.messages.get_mut(at)) { edit_text(step, ordinal, |text| full.clone_into(text)); }
        }
        for message in messages {
            let followed_live = ready && !gapped.as_ref().is_some_and(|steps| steps.contains(message.id()));
            seal_followed(transcript, message, followed_live);
        }
    }
}

/// React's `projectAssistantContent`: in a page, a text with anything after it in its step has ended.
/// React reads no page while the stream tells the step whole (`followed_live`), so there the stream ends its text.
pub(super) fn seal_followed(transcript: &KitTranscript, message: &mut Message, followed_live: bool) {
    if open_step(message).is_none() { return; }
    let Message::Assistant(step) = message else { return };
    let at = find(transcript, &step.id);
    let (created, last) = (step.created, step.parts.len().saturating_sub(1));
    let mut ordinal = 0;
    step.parts.update_each(|index, part| {
        let model::Part::Text { text, completed } = part else { return false };
        let shown = at.and_then(|at| text_at(transcript, at, ordinal));
        ordinal += 1;
        if index >= last || text.is_empty() || completed.get().is_some() { return false; }
        if let Some((local, ended)) = shown {
            if followed_live && !ended { return false; }
            // The merge keeps a local text that ended, unless the page has more of it.
            if ended && (local.len() >= text.len() || !text.starts_with(local)) { return false; }
            if local.starts_with(text.as_str()) { local.clone_into(text); }
        }
        *completed = model::OptTimestamp::some(created);
        true
    });
}

fn edit(transcript: &mut KitTranscript, data: &Value, change: impl FnOnce(&mut String)) -> Option<usize> {
    let at = find(transcript, data["assistantMessageID"].as_str()?)?;
    let ordinal = usize::try_from(data["ordinal"].as_u64()?).ok()?;
    let Message::Assistant(step) = &mut transcript.messages[at] else { return None };
    edit_text(step, ordinal, change);
    Some(at)
}

impl Side {
    pub(super) fn mark_gap(&mut self) {
        self.coverage.mark_gap(&self.transcript, &mut self.gapped);
        self.streamed.restart();
    }
}

impl Store {
    pub(super) fn mark_main_gap(&mut self) {
        if let Some(transcript) = &self.chat.transcript {
            self.chat.paging.coverage.mark_gap(transcript, &mut self.chat.gapped);
        }
        self.chat.paging.streamed.restart();
    }

    pub(super) fn stream_opened(&mut self) -> (bool, [bool; Place::ALL.len()]) {
        let running = |ready: bool, transcript: &KitTranscript| ready && transcript.messages.iter().any(|message| open_step(message).is_some());
        let open = self.chat.transcript.as_ref().is_some_and(|transcript| running(self.chat.history_ready, transcript));
        if open { self.mark_main_gap(); } else { self.chat.paging.streamed.restart(); }
        let sides = Place::ALL.map(|place| self.chat.side_mut(place).is_some_and(|side| {
            let open = running(side.history_ready, &side.transcript);
            if open { side.mark_gap(); } else { side.streamed.restart(); }
            open
        }));
        (open, sides)
    }
}

/// Missing parts share a session-scoped recovery cooldown, like React's
/// materialization requests. A completed step after a gap can still force a read.
pub(super) fn admit_materialization_read(previous: &mut Option<Instant>, ty: &str, now: Instant) -> bool {
    if !ty.ends_with(".delta") { return true; }
    const COOLDOWN: std::time::Duration = std::time::Duration::from_secs(5);
    if previous.is_some_and(|at| now.saturating_duration_since(at) < COOLDOWN) { return false; }
    *previous = Some(now);
    true
}

/// When the server made the event: this machine's clock may differ from the server's, whose time the question has.
fn event_time(data: &Value) -> i64 { data["eventCreated"].as_i64().unwrap_or_else(now_ms) }

pub(super) fn apply_event(
    transcript: &mut KitTranscript,
    gap: &mut Option<HashSet<String>>,
    ty: &str,
    data: &Value,
) -> (Option<usize>, bool) {
    if data["sessionID"].as_str() != Some(transcript.session.as_str()) {
        return (None, false);
    }
    let text = ty == "session.text.delta";
    let reasoning = ty == "session.reasoning.delta";
    let raw_tool = ty == "session.tool.input.delta";
    if (text || reasoning || raw_tool) && let Some(id) = data["assistantMessageID"].as_str() {
        let owner = transcript.messages.iter().rev().find_map(|message| match message {
            Message::Assistant(step) if step.id == id => Some(step),
            _ => None,
        });
        let ordinal = data["ordinal"].as_u64().and_then(|value| usize::try_from(value).ok());
        let has_part = owner.is_some_and(|step| {
            if raw_tool {
                return data["id"].as_str().is_some_and(|id| step.parts.iter().any(|part| matches!(part, model::Part::Tool(tool) if &*tool.id == id)));
            }
            let is_kind = |part: &model::Part| if text { matches!(part, model::Part::Text { .. }) } else { matches!(part, model::Part::Reasoning { .. }) };
            ordinal.map_or_else(|| step.parts.last().is_some_and(is_kind), |ordinal| step.parts.iter().filter(|part| is_kind(part)).nth(ordinal).is_some())
        });
        if !has_part {
            return (None, true);
        }
    }
    let Some(gapped) = gap else {
        return (transcript.apply_from(ty, data, event_time(data)), false);
    };
    let applied = transcript.apply_caught_from(ty, data, event_time(data), gapped);
    if gapped.is_empty() {
        *gap = None;
    }
    applied
}

#[cfg(test)]
mod tests {
    use super::{KitTranscript, Message, StreamedText, model};
    use crate::sync::rows;
    use serde_json::{Value, json};
    use std::collections::HashSet;

    struct Chat { stream: StreamedText, transcript: KitTranscript, gapped: Option<HashSet<String>>, ready: bool, id: String }

    impl Chat {
        fn new(id: &str) -> Self {
            let transcript = KitTranscript { session: "s".into(), ..KitTranscript::default() };
            Self { stream: StreamedText::default(), transcript, gapped: None, ready: false, id: id.into() }
        }

        fn send(&mut self, ty: &str, extra: &Value) {
            let mut data = json!({"sessionID": "s", "assistantMessageID": self.id, "ordinal": 0});
            data.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            self.stream.follow(&mut self.transcript, &mut self.gapped, self.ready, ty, &data);
        }

        fn say(&mut self, delta: &str) { self.send("session.text.delta", &json!({"delta": delta})); }

        fn land(&mut self, epoch: u64, text: &str) {
            let page = json!({"id": self.id, "type": "assistant", "time": {"created": 1}, "content": [{"type": "text", "text": text}]});
            let mut messages: Vec<Message> = vec![model::parse_message(&page).unwrap()];
            self.stream.land(&mut self.transcript, &mut self.gapped, self.ready, epoch, &mut messages);
            match self.gapped.as_mut() {
                Some(steps) => self.transcript.merge_caught(messages, steps),
                None => self.transcript.merge(messages),
            }
            self.ready = true;
        }

        fn text(&self) -> String { rows::text(self.transcript.messages.last().unwrap()) }
    }

    #[test]
    fn a_reload_mid_answer_shows_one_whole_text_wherever_the_page_was_cut() {
        let deltas = ["The ", "cat ", "and ", "the ", "cat ", "sat", ".\n\n", "The ", "end"];
        for opened in 0..deltas.len() {
            for cut in opened..=deltas.len() {
                for landed in opened..=deltas.len() {
                    let mut chat = Chat::new(&format!("msg_reload_{opened}_{cut}_{landed}"));
                    for delta in &deltas[opened..landed] { chat.say(delta); }
                    chat.land(0, &deltas[..cut].concat());
                    for delta in &deltas[landed..] { chat.say(delta); }
                    let shown = chat.text();
                    let whole = deltas.concat();
                    assert!(whole.starts_with(&shown), "{opened} {cut} {landed}: {shown:?}");
                    chat.send("session.text.ended", &json!({"text": whole}));
                    assert_eq!(chat.text(), whole);
                }
            }
        }
    }

    #[test]
    fn distinct_text_is_whole_before_the_answer_ends() {
        let deltas: Vec<String> = (0..12).map(|at| format!("part {at}, ")).collect();
        for cut in 0..deltas.len() {
            for landed in 0..deltas.len() {
                let mut chat = Chat::new(&format!("msg_distinct_{cut}_{landed}"));
                for delta in &deltas[..landed] { chat.say(delta); }
                chat.land(0, &deltas[..cut].concat());
                for delta in &deltas[landed..] { chat.say(delta); }
                assert_eq!(chat.text(), deltas.concat(), "{cut} {landed}");
            }
        }
    }

    fn land_before_a_call(chat: &mut Chat, epoch: u64, text: &str) {
        let page = json!({"id": chat.id, "type": "assistant", "time": {"created": 1}, "content": [
            {"type": "text", "text": text},
            {"type": "tool", "id": "call_held", "name": "read", "time": {"created": 1}, "state": {"status": "streaming", "input": "{"}},
        ]});
        let mut messages = vec![model::parse_message(&page).unwrap()];
        chat.stream.land(&mut chat.transcript, &mut chat.gapped, chat.ready, epoch, &mut messages);
        match chat.gapped.as_mut() {
            Some(steps) => chat.transcript.merge_caught(messages, steps),
            None => chat.transcript.merge(messages),
        }
        chat.ready = true;
    }

    fn first_text_ended(chat: &Chat) -> bool {
        super::text_at(&chat.transcript, chat.transcript.messages.len() - 1, 0).unwrap().1
    }

    #[test]
    fn a_text_followed_by_a_call_has_ended_in_a_chat_opened_mid_turn() {
        let mut chat = Chat::new("msg_opened_mid_turn");
        land_before_a_call(&mut chat, 0, "Reading the notes.");
        assert!(first_text_ended(&chat));
        assert_eq!(chat.text(), "Reading the notes.");
        chat.send("session.text.ended", &json!({"text": "Reading the notes. Done."}));
        assert_eq!(chat.text(), "Reading the notes. Done.");

        let mut last = Chat::new("msg_opened_mid_text");
        last.land(0, "Reading the");
        assert!(!first_text_ended(&last));
    }

    #[test]
    fn a_page_that_ends_a_text_keeps_the_longer_copy_of_it() {
        let mut chat = Chat::new("msg_sealed_behind");
        chat.ready = true;
        chat.send("session.step.started", &json!({}));
        chat.send("session.text.started", &json!({}));
        chat.say("Reading the notes.");
        land_before_a_call(&mut chat, 0, "Reading the notes.");
        assert!(!first_text_ended(&chat), "the stream tells when this text ends");
        chat.gapped = Some(chat.transcript.open_steps());
        land_before_a_call(&mut chat, 0, "Reading");
        assert!(first_text_ended(&chat));
        assert_eq!(chat.text(), "Reading the notes.");

        let mut early = Chat::new("msg_sealed_early");
        early.stream.restart();
        land_before_a_call(&mut early, 0, "Reading");
        let epoch = early.stream.epoch();
        land_before_a_call(&mut early, epoch, "Reading the notes.");
        assert_eq!(early.text(), "Reading the notes.");
    }

    #[test]
    fn a_page_read_before_the_stream_opened_waits_for_a_newer_one() {
        let mut chat = Chat::new("msg_before_open");
        let early = chat.stream.epoch();
        chat.stream.restart();
        chat.say("four ");
        chat.land(early, "one two ");
        assert!(chat.stream.take_reread());
        chat.say("five ");
        assert_eq!(chat.text(), "one two ");
        chat.land(chat.stream.epoch(), "one two three four ");
        chat.say("six");
        assert_eq!(chat.text(), "one two three four five six");
        assert!(!chat.stream.take_reread());
    }

    #[test]
    fn a_dropped_stream_grows_again_after_its_page() {
        let mut chat = Chat::new("msg_dropped");
        chat.ready = true;
        chat.send("session.step.started", &json!({}));
        chat.send("session.text.started", &json!({}));
        chat.say("one ");
        chat.gapped = Some(chat.transcript.open_steps());
        chat.stream.restart();
        chat.say("three ");
        assert_eq!(chat.text(), "one ");
        chat.land(chat.stream.epoch(), "one two three ");
        chat.say("four");
        assert_eq!(chat.text(), "one two three four");
    }

    #[test]
    fn a_line_expected_twice_before_a_drop_is_not_swallowed_after_it() {
        let mut chat = Chat::new("msg_stale_mark");
        chat.ready = true;
        chat.send("session.step.started", &json!({}));
        chat.send("session.text.started", &json!({}));
        chat.say("Header");
        chat.land(chat.stream.epoch(), "Header\n");
        chat.gapped = Some(chat.transcript.open_steps());
        chat.stream.restart();
        chat.say("body");
        chat.land(chat.stream.epoch(), "Header\nbody");
        chat.say("\n");
        chat.land(chat.stream.epoch(), "Header\nbody\nmore ");
        chat.say("more ");
        chat.say("end");
        assert_eq!(chat.text(), "Header\nbody\nmore end");
    }

    fn landed_late(chat: &mut Chat, content: &Value) {
        let page = json!({"id": chat.id, "type": "assistant", "time": {"created": 1}, "content": content});
        let mut messages = vec![model::parse_message(&page).unwrap()];
        let epoch = chat.stream.epoch();
        chat.stream.land(&mut chat.transcript, &mut chat.gapped, chat.ready, epoch, &mut messages);
        match chat.gapped.as_mut() {
            Some(steps) => chat.transcript.merge_caught(messages, steps),
            None => chat.transcript.merge(messages),
        }
        chat.ready = true;
    }

    fn step(chat: &Chat) -> &model::Assistant {
        let Some(Message::Assistant(step)) = chat.transcript.messages.last() else { panic!("expected a step") };
        step
    }

    #[test]
    fn a_step_starts_and_ends_at_the_servers_time() {
        let mut chat = Chat::new("msg_server_time");
        chat.ready = true;
        chat.send("session.step.started", &json!({"eventCreated": 1_000}));
        chat.send("session.step.ended", &json!({"finish": "stop", "eventCreated": 13_500}));
        assert_eq!((step(&chat).created, step(&chat).completed.get()), (1_000, Some(13_500)));
    }

    #[test]
    fn a_page_read_before_the_step_ended_does_not_open_it_again() {
        let mut chat = Chat::new("msg_ended_before_page");
        chat.ready = true;
        chat.send("session.step.started", &json!({}));
        chat.send("session.text.started", &json!({}));
        chat.say("Done.");
        chat.send("session.text.ended", &json!({"text": "Done."}));
        chat.send("session.step.ended", &json!({"finish": "stop"}));
        landed_late(&mut chat, &json!([{"type": "text", "text": ""}]));
        assert!(step(&chat).completed.is_some());
        assert_eq!(chat.text(), "Done.");
        assert!(!chat.stream.take_reread());

        chat.send("session.step.started", &json!({}));
        landed_late(&mut chat, &json!([{"type": "text", "text": "Done."}]));
        assert!(step(&chat).completed.is_none());
    }

    #[test]
    fn a_step_that_ended_before_the_first_page_landed_is_read_again() {
        for ty in ["session.step.ended", "session.tool.success"] {
            let mut chat = Chat::new("msg_ended_unseen");
            chat.send(ty, &json!({"id": "call_unseen"}));
            let page = json!([{"type": "tool", "id": "call_unseen", "name": "read", "state": {"status": "running", "input": {}}}]);
            landed_late(&mut chat, &page);
            assert!(chat.stream.take_reread(), "{ty}");
            landed_late(&mut chat, &page);
            assert!(!chat.stream.take_reread(), "{ty}");
        }
    }
}
