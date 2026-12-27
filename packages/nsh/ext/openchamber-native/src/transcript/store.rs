//! The transcript stores: a session's messages and parts, kept in Rust, one
//! store for the open session and one for the side session beside it.
//!
//! Text bodies never cross into TSX. Each text, reasoning and tool part has
//! a signal of its own that the part's view binds to, so a streamed delta
//! reaches exactly the one `TextView` that shows it without a JS turn. TSX
//! gets the structure only (`MessageShell`, `PartShell`): which messages and
//! parts exist and where each tool call is, posted as changes when it moves.

use std::{
    cell::RefCell,
    collections::{HashMap, HashSet, VecDeque},
    rc::Rc,
};

use nsh_core::prelude::*;

use crate::app_window;
use crate::sync::Place;

use super::{
    model::{Event, Message, Part, PartKind, Role, ToolStatus},
    prompt_text::PromptNames,
    source::{Following, SessionInfo, TranscriptSource},
};

/// A part's live values, which its view binds to.
#[derive(Clone, Copy)]
pub struct PartSignals {
    /// Text and reasoning: the text; a tool: its output.
    pub text: Signal<SharedString>,
    /// The text is still arriving.
    pub live: Signal<bool>,
    /// Bumped when anything else about the part changes (a tool's status,
    /// its change).
    pub revision: Signal<u32>,
}

struct Entry {
    part: Part,
    /// Made when a view first binds to the part; until then a change only
    /// updates the record.
    signals: Option<PartSignals>,
    /// The owner of `signals` when another store of the window made them, for the same session.
    lender: Option<Owner>,
    /// A streaming answer that shows something already.
    shown: bool,
    /// How many closed UI blocks a streaming answer holds.
    blocks: usize,
}

/// Whether `part` is a streaming answer that shows something.
fn shows_live_text(part: &Part) -> bool {
    part.live && part.kind == PartKind::Text && super::stream_commit::has_shown_streamed_text(&part.text)
}

/// A message as TSX sees it: everything but its parts' bodies.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct MessageShell {
    /// The message's id.
    pub id: SharedString,
    /// `"user"`, `"assistant"`, `"shell"`, `"notice"`, `"idle"` or `"other"`.
    pub role: SharedString,
    /// Whether the prompt has a visible origin chip, even when its text is invisible.
    pub prompt_origin_session_id: Option<SharedString>,
    pub prompt_origin_title: Option<SharedString>,
    /// `true` for a prompt a schedule sent.
    pub scheduled: Option<bool>,
    /// The server's message behind a notice, as JSON.
    pub notice: Option<SharedString>,
    /// When it was created (ms since the epoch).
    pub created: f64,
    /// When the assistant finished it.
    pub completed: Option<f64>,
    /// The provider of the model that wrote it.
    pub provider_id: Option<SharedString>,
    /// The model that wrote it.
    pub model_id: Option<SharedString>,
    /// The model variant (effort) it ran with.
    pub variant: Option<SharedString>,
    /// The agent that wrote it.
    pub agent: Option<SharedString>,
    /// Why the assistant stopped.
    pub finish: Option<SharedString>,
    /// The serialized structured error, including any provider response body.
    pub error: Option<SharedString>,
    /// The server holds this prompt undelivered: `"steer"` or `"queue"`.
    pub waiting: Option<SharedString>,
    pub retry: Option<SharedString>,
    /// Its parts, in order.
    pub parts: Vec<PartShell>,
}

/// A part as TSX sees it: no text, only what decides its row.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PartShell {
    /// The part's id.
    pub id: SharedString,
    /// The message it belongs to.
    pub message_id: SharedString,
    /// `"text"`, `"reasoning"`, `"tool"`, `"file"` or `"agent"`.
    pub kind: SharedString,
    /// A tool's name.
    pub tool: Option<SharedString>,
    /// A tool's status: `"pending"`, `"running"`, `"completed"` or `"error"`.
    pub status: Option<SharedString>,
    pub can_background: Option<bool>,
    /// What a tool acts on (a path, a pattern, a command); a file's or an
    /// agent's name.
    pub target: Option<SharedString>,
    /// A file's media type.
    pub mime: Option<SharedString>,
    /// The address of a file the server read from a path.
    pub url: Option<SharedString>,
    /// A file's size in bytes.
    pub size: f64,
    /// Lines a tool's change added.
    pub additions: u32,
    /// Lines a tool's change removed.
    pub deletions: u32,
    /// The tool changed a file and has a diff to show.
    pub has_diff: bool,
    /// The start of a reasoning or user text part, on one line, for a
    /// collapsed row (at most 160 characters).
    pub preview: Option<SharedString>,
    /// Whether the text shows anything: the whole of it, independently of the
    /// truncated preview, or what a streaming answer has committed so far.
    pub has_visible_text: Option<bool>,
    /// The answer text draws a UI block (an openui-lang fence).
    pub has_ui_block: bool,
    /// Identity of finalized content used by the result-card selector.
    pub finalized_content: Option<SharedString>,
    /// The text is still arriving.
    pub live: bool,
    /// When it started (ms since the epoch).
    pub started: Option<f64>,
    /// When it ended.
    pub ended: Option<f64>,
}

/// A change TSX hears about: a message or part that appeared or moved,
/// a page read that replaced the history, or the session starting or
/// stopping work.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct TranscriptChange {
    /// `"message"`, `"part"`, `"removed"`, `"replace"`, `"prepend"` or `"busy"`.
    pub kind: SharedString,
    /// The message, for `"message"` (with its parts) and `"removed"` (its id).
    pub message: Option<MessageShell>,
    /// The part, for `"part"`.
    pub part: Option<PartShell>,
    /// The history, oldest first, for `"replace"` and `"prepend"`.
    pub messages: Option<Vec<MessageShell>>,
    /// The staged history, if any, accompanying a replacement.
    pub revert: Option<RevertView>,
    /// Whether the session works, for `"busy"`.
    pub busy: Option<bool>,
}

#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct RevertView {
    pub message_id: SharedString,
    pub prompts: Vec<RevertedPrompt>,
}

#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct RevertedPrompt {
    pub id: SharedString,
    pub text: SharedString,
}

/// A prompt's whole text: its text parts, joined by newlines.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PromptText {
    pub id: SharedString,
    pub text: SharedString,
}

/// The session a transcript shows, as TSX sees it.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct SessionShell {
    /// The session's id.
    pub id: SharedString,
    /// Its title.
    pub title: SharedString,
    /// Its directory.
    pub directory: SharedString,
    /// How many messages it holds.
    pub messages: u32,
    /// How many parts they hold.
    pub parts: u32,
    pub revert: Option<RevertView>,
}

#[derive(Default)]
pub struct Store {
    session: Option<SessionInfo>,
    mirrors_live_session: bool,
    messages: Vec<Message>,
    revert: Option<String>,
    revert_cut: Option<String>,
    index: HashMap<String, usize>,
    parts: HashMap<String, Entry>,
    /// The parts of the sessions left last, oldest first. The chat just left still reads them
    /// while it covers the next one, and their signals serve the part again when its session comes back.
    left: VecDeque<(String, HashMap<String, Entry>)>,
    owner: Option<Owner>,
    /// Owners of closed stores whose signals this one's parts still use.
    kept: Vec<Owner>,
    busy: bool,
    listeners: Vec<(u32, Callback<Vec<TranscriptChange>>)>,
    next_listener: u32,
    following: Option<Following>,
    /// Signal writes held until the store is released: a write notifies at
    /// once, and a binding it wakes may read the store.
    writes: Vec<Box<dyn FnOnce()>>,
}

/// Which of the window's transcripts: the open session's, or the one of the
/// side session in a place beside it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Slot {
    Main,
    Side(Place),
}

impl Slot {
    /// The open session's first.
    pub const ALL: [Self; 1 + Place::ALL.len()] = [Self::Main, Self::Side(Place::Btw), Self::Side(Place::Panel)];
}

/// Bumped when a part a view asked for too early arrives.
#[derive(Clone, Default, PartialEq)]
struct PartArrivals(u32);

thread_local! {
    static MISSED: RefCell<HashSet<String>> = RefCell::new(HashSet::new());
    static STORES: Stores = Stores::default();
}

/// The app's transcript store.
pub fn store() -> Rc<RefCell<Store>> {
    store_of(Slot::Main)
}

/// The store of `slot` in this window.
pub fn store_of(slot: Slot) -> Rc<RefCell<Store>> {
    let all = app_window::own(|| STORES.with(Clone::clone), Stores::default);
    match slot {
        Slot::Main => all.main,
        Slot::Side(place) => Rc::clone(&all.sides[place as usize]),
    }
}

#[derive(Clone, Default)]
struct Stores {
    main: Rc<RefCell<Store>>,
    sides: [Rc<RefCell<Store>>; Place::ALL.len()],
}

/// Empties this window's stores when it closes or leaves the server their sessions are on.
pub(crate) fn forget_window() {
    Slot::ALL.into_iter().for_each(close_in);
}

/// Forgets the session of `slot` and its history.
///
/// The parts' signals and the follow task live under the store's owner: it goes, or each panel
/// that opens and closes leaves them behind. Views still reading them unmount in the same
/// update, so it goes once that update rendered. A store that shows the same session can use the
/// signals too, and then it keeps the owner until it closes itself.
pub fn close_in(slot: Slot) {
    let owners = store_of(slot).borrow_mut().close();
    for owner in owners {
        let user = Slot::ALL.into_iter().filter(|&other| other != slot).map(store_of).find(|store| store.borrow().borrows_from(owner));
        match user {
            Some(store) => store.borrow_mut().kept.push(owner),
            None => nsh_core::element::after_render(move || owner.dispose()),
        }
    }
}

/// Forgets the parts views asked for too early, once no server is left that could send them.
pub(crate) fn forget_missed() {
    MISSED.with_borrow_mut(HashSet::clear);
}

/// The stores that answer for `part_id`: those whose session has it, the open one first, or else
/// the first that left such a session.
fn holders(part_id: &str) -> Vec<Slot> {
    let shown: Vec<Slot> = Slot::ALL.into_iter().filter(|&slot| store_of(slot).borrow().parts.contains_key(part_id)).collect();
    if !shown.is_empty() {
        return shown;
    }
    Slot::ALL.into_iter().find(|&slot| store_of(slot).borrow().entry(part_id).is_some()).into_iter().collect()
}

/// The live values of `part_id`, once a store has the part: made the
/// first time a view asks (views run with the reactive graph entered). A
/// part view names only its part, so with one session in several places every
/// store that shows it writes the same values, and the view stays live
/// whichever place goes first. A view that asks before the part is
/// here asks again when it arrives: a sent prompt's row is drawn first.
pub fn part_signals(part_id: &str) -> Option<PartSignals> {
    let holders = holders(part_id);
    let Some(&first) = holders.first() else {
        if !part_id.is_empty() {
            MISSED.with_borrow_mut(|missed| missed.insert(part_id.to_owned()));
            global::<PartArrivals>().get();
        }
        return None;
    };
    let made = |slot: Slot| {
        let store = store_of(slot);
        let store = store.borrow();
        let entry = store.entry(part_id)?;
        Some((entry.signals?, entry.lender.or(store.owner)?))
    };
    // The open chat's store never closes while the window lives, so it keeps to signals of its own.
    let known = made(first).or_else(|| if first == Slot::Main { None } else { holders.iter().copied().find_map(made) });
    let (signals, owner) = match known {
        Some(known) => known,
        None => {
            let store = store_of(first);
            let mut store = store.borrow_mut();
            let owner = store.owner();
            let part = &store.entry(part_id)?.part;
            let (text, live) = (SharedString::from(part.text.clone()), part.live);
            (owner.run(|| PartSignals { text: signal(text), live: signal(live), revision: signal(0_u32) }), owner)
        }
    };
    for slot in holders {
        let store = store_of(slot);
        let mut store = store.borrow_mut();
        let own = store.owner == Some(owner);
        if let Some(entry) = store.entry_mut(part_id).filter(|entry| entry.signals.is_none()) {
            entry.signals = Some(signals);
            entry.lender = (!own).then_some(owner);
        }
    }
    Some(signals)
}

/// A part's record, once a store has it (the open session's first).
pub fn part(part_id: &str) -> Option<Part> {
    with_part(part_id, Part::clone)
}

pub(super) fn with_part<T>(part_id: &str, read: impl Fn(&Part) -> T) -> Option<T> {
    let store = store_of(*holders(part_id).first()?);
    let store = store.borrow();
    Some(read(&store.entry(part_id)?.part))
}

/// What the prompt text part `part_id` can name besides skills: the agent
/// of its message, in the first text that has it, and the files. `None` for
/// a part of another message.
pub(super) fn prompt_names(part_id: &str) -> Option<PromptNames> {
    holders(part_id).into_iter().find_map(|slot| {
        let store = store_of(slot);
        let store = store.borrow();
        let own = &store.entry(part_id)?.part;
        let message = &store.messages[*store.index.get(&own.message_id)?];
        if message.role != Role::User {
            return None;
        }
        let parts = || message.parts.iter().filter_map(|id| store.parts.get(id)).map(|entry| &entry.part);
        let named = |kind: PartKind| parts().filter(move |part| part.kind == kind).filter_map(|part| part.name.clone().map(SharedString::from));
        let agent = named(PartKind::Agent).next().filter(|agent| {
            let token = format!("@{agent}");
            parts().find(|part| part.kind == PartKind::Text && part.text.contains(&token)).is_some_and(|part| part.id == part_id)
        });
        Some(PromptNames { agent, skills: Vec::new(), files: named(PartKind::File).collect() })
    })
}

fn part_in(slot: Slot, part_id: &str) -> Option<Part> {
    store_of(slot).borrow().parts.get(part_id).map(|entry| entry.part.clone())
}

fn shell_of_part(part: &Part, user: bool) -> PartShell {
    let tool = part.tool.as_ref();
    let file = part.file.as_ref();
    let (additions, deletions) = tool.map(|tool| tool.line_counts()).unwrap_or((0, 0));
    PartShell {
        id: part.id.clone().into(),
        message_id: part.message_id.clone().into(),
        kind: part.kind.name().into(),
        tool: tool.map(|tool| tool.name.clone().into()),
        status: tool.map(|tool| tool.status.name().into()),
        can_background: tool.is_some_and(|tool| tool.can_background()).then_some(true),
        target: tool.and_then(|tool| tool.target()).or_else(|| part.name.clone()).map(Into::into),
        mime: file.map(|file| file.mime.clone().into()),
        url: file.and_then(|file| file.url.clone()).map(Into::into),
        size: file.map_or(0.0, |file| file.bytes.len() as f64),
        additions,
        deletions,
        has_diff: tool.is_some_and(|tool| tool.patch().is_some()),
        preview: (part.kind == PartKind::Reasoning || user).then(|| preview(&part.text)),
        has_visible_text: match part.kind {
            PartKind::Text if part.live => Some(super::stream_commit::has_shown_streamed_text(&part.text)),
            PartKind::Text | PartKind::Reasoning if !part.live => Some(!super::stream_commit::is_invisible_text(&part.text)),
            _ => None,
        },
        has_ui_block: !user && part.kind == PartKind::Text && super::ui_blocks::has_ui_block(&part.text),
        finalized_content: (!part.live && part.ended.is_some() && part.kind == PartKind::Text).then(|| {
            use std::hash::{Hash, Hasher};
            let mut hash = std::collections::hash_map::DefaultHasher::new();
            part.text.hash(&mut hash);
            format!("{:016x}", hash.finish()).into()
        }),
        live: part.live,
        started: part.started,
        ended: part.ended,
    }
}

/// The calls a running script has made so far, which its row lists, and the command it waits for, which its row stops.
fn running_work(part: &Part) -> Option<[Option<&serde_json::Value>; 2]> {
    let metadata = &part.tool.as_ref().filter(|tool| tool.status == ToolStatus::Running)?.metadata;
    Some(["toolCalls", "shellID"].map(|key| metadata.get(key)))
}

/// `text` on one line, cut at 160 characters.
/// The title of a subagent's report, empty when it has none, and `None` for any other notice.
fn subagent_run_title(notice: &str) -> Option<String> {
    let record: serde_json::Value = serde_json::from_str(notice).ok()?;
    let text = |path: &str| record.pointer(path).and_then(serde_json::Value::as_str);
    let run = text("/metadata/source") == Some("subagent")
        && text("/metadata/childID").is_some_and(|child| !child.is_empty())
        && matches!(text("/metadata/state"), Some("running" | "completed" | "error" | "cancelled"));
    run.then(|| text("/description").unwrap_or_default().to_owned())
}

fn preview(text: &str) -> SharedString {
    let line: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut cut: String = line.chars().take(160).collect();
    if cut.len() < line.len() {
        cut.push('…');
    }
    cut.into()
}

/// Sessions besides the open one whose parts stay readable: `KEPT_ROWS` in `row-snapshot.ts`, less one.
/// The chat left behind while others are clicked through goes before its parts do (`CHATS_PASSED` in
/// `chat-left-on-screen.ts`), or its rows would hold on to signals nobody writes.
const LEFT_SESSIONS: usize = 3;

impl Store {
    fn entry_mut(&mut self, id: &str) -> Option<&mut Entry> {
        match self.parts.get_mut(id) {
            Some(entry) => Some(entry),
            None => self.left.iter_mut().find_map(|(_, parts)| parts.get_mut(id)),
        }
    }

    fn entry(&self, id: &str) -> Option<&Entry> {
        self.parts.get(id).or_else(|| self.left.iter().find_map(|(_, parts)| parts.get(id)))
    }

    fn shell_of_message(&self, message: &Message) -> MessageShell {
        MessageShell {
            id: message.id.clone().into(),
            role: message.role.name().into(),
            prompt_origin_session_id: message.prompt_origin.as_ref().map(|origin| origin.0.clone().into()),
            prompt_origin_title: message.prompt_origin.as_ref().and_then(|origin| origin.1.clone()).map(Into::into),
            scheduled: message.scheduled.then_some(true),
            notice: message.notice.clone().map(Into::into),
            created: message.created,
            completed: message.completed,
            provider_id: message.provider_id.clone().map(Into::into),
            model_id: message.model_id.clone().map(Into::into),
            variant: message.variant.clone().map(Into::into),
            agent: message.agent.clone().map(Into::into),
            finish: message.finish.clone().map(Into::into),
            error: message.error.clone().map(Into::into),
            waiting: None,
            retry: message.retry.clone().map(Into::into),
            parts: message
                .parts
                .iter()
                .filter_map(|id| self.parts.get(id))
                .map(|entry| shell_of_part(&entry.part, message.role == Role::User))
                .collect(),
        }
    }

    /// Every message this store holds, in order, bodies included: the
    /// reply-command lookup reads its synthetic and shell rows.
    pub(super) fn reply_messages(&self) -> &[Message] {
        &self.messages
    }

    /// Whether this store holds the message `id`.
    pub(super) fn holds_message(&self, id: &str) -> bool {
        self.index.contains_key(id)
    }

    /// Whether this store shows the session `id`.
    pub(super) fn shows(&self, id: &str) -> bool {
        self.session.as_ref().is_some_and(|session| session.id == id)
    }

    /// A part's record, while the store holds it.
    pub(super) fn reply_part(&self, part_id: &str) -> Option<&Part> {
        self.parts.get(part_id).map(|entry| &entry.part)
    }

    /// The session, if one is open.
    pub fn session(&self) -> Option<SessionShell> {
        let session = self.session.as_ref()?;
        Some(SessionShell {
            id: session.id.clone().into(),
            title: session.title.clone().into(),
            directory: session.directory.clone().into(),
            messages: self.messages.len() as u32,
            parts: self.parts.len() as u32,
            revert: self.revert_view(),
        })
    }

    /// Every message, in order.
    pub fn messages(&self) -> Vec<MessageShell> {
        self.messages[..self.visible_end()].iter().map(|message| self.shell_of_message(message)).collect()
    }

    /// The whole text of every shown prompt, in order: the shells carry only
    /// a preview, and the Timeline's search reads the whole prompt.
    pub fn prompt_texts(&self) -> Vec<PromptText> {
        self.messages[..self.visible_end()]
            .iter()
            .filter(|message| message.role == Role::User)
            .map(|message| PromptText {
                id: message.id.clone().into(),
                text: message
                    .parts
                    .iter()
                    .filter_map(|part| self.parts.get(part))
                    .filter(|entry| entry.part.kind == PartKind::Text)
                    .map(|entry| entry.part.text.as_str())
                    .collect::<Vec<_>>()
                    .join("\n")
                    .into(),
            })
            .collect()
    }

    fn visible_end(&self) -> usize {
        self.revert.as_ref().and_then(|id| {
            self.index.get(id).or_else(|| self.revert_cut.as_ref().and_then(|cut| self.index.get(cut)))
        }).copied().unwrap_or(self.messages.len())
    }

    fn revert_view(&self) -> Option<RevertView> {
        let id = self.revert.as_ref()?;
        let prompts = self.messages[self.visible_end()..].iter().filter_map(|message| {
            let text = match message.role {
                Role::User => message.parts.iter().filter_map(|part| self.parts.get(part))
                    .find(|entry| entry.part.kind == PartKind::Text)
                    .map(|entry| preview(&entry.part.text)).unwrap_or_default(),
                _ => preview(&subagent_run_title(message.notice.as_deref()?)?),
            };
            Some(RevertedPrompt { id: message.id.clone().into(), text })
        }).collect();
        Some(RevertView { message_id: id.clone().into(), prompts })
    }

    pub fn busy(&self) -> bool {
        self.busy
    }

    fn insert_part(&mut self, part: Part) -> bool {
        if let Some(entry) = self.parts.get_mut(&part.id) {
            let structural = shell_of_part(&entry.part, false) != shell_of_part(&part, false)
                || running_work(&entry.part) != running_work(&part);
            let text_changed = entry.part.text != part.text;
            let live_changed = entry.part.live != part.live;
            entry.part = part;
            entry.shown = shows_live_text(&entry.part);
            let Some(signals) = entry.signals else {
                return structural;
            };
            if text_changed {
                let text = SharedString::from(entry.part.text.clone());
                self.writes.push(Box::new(move || signals.text.set(text)));
            }
            if live_changed {
                let live = entry.part.live;
                self.writes.push(Box::new(move || signals.live.set(live)));
            }
            if structural {
                self.writes.push(Box::new(move || signals.revision.update(|n| *n += 1)));
            }
            return structural;
        }
        if let Some(&at) = self.index.get(&part.message_id) {
            let message = &mut self.messages[at];
            if !message.parts.contains(&part.id) {
                message.parts.push(part.id.clone());
            }
            // The prompt's text names its files and agent, and it can be drawn before they come.
            if matches!(part.kind, PartKind::Agent | PartKind::File) {
                for signals in message.parts.iter().filter_map(|id| self.parts.get(id)?.signals) {
                    self.writes.push(Box::new(move || signals.revision.update(|n| *n += 1)));
                }
            }
        }
        if MISSED.with_borrow_mut(|missed| missed.remove(&part.id)) {
            self.writes.push(Box::new(|| global::<PartArrivals>().update(|arrivals| arrivals.0 += 1)));
        }
        let shown = shows_live_text(&part);
        self.parts.insert(part.id.clone(), Entry { part, signals: None, lender: None, shown, blocks: 0 });
        true
    }

    /// Gives a part the signals its views kept from the last visit, and writes what they should say now.
    /// Signals another store kept current meanwhile (`in_use`) stay as they are: this history can be older.
    fn hand_back(&mut self, id: &str, signals: PartSignals, lender: Option<Owner>, in_use: bool) {
        let Some(entry) = self.parts.get_mut(id) else { return };
        entry.signals = Some(signals);
        entry.lender = lender;
        if in_use {
            return;
        }
        let (text, live) = (SharedString::from(entry.part.text.clone()), entry.part.live);
        let revised = entry.part.tool.is_some() || entry.part.kind == PartKind::Text;
        self.writes.push(Box::new(move || {
            signals.text.set(text);
            signals.live.set(live);
            if revised {
                signals.revision.update(|n| *n += 1);
            }
        }));
    }

    fn upsert_message(&mut self, mut message: Message) -> bool {
        if let Some(&at) = self.index.get(&message.id) {
            message.parts = std::mem::take(&mut self.messages[at].parts);
            let changed = self.messages[at] != message;
            self.messages[at] = message;
            return changed;
        }
        let mut orphans: Vec<String> = self
            .parts
            .values()
            .filter(|entry| entry.part.message_id == message.id && !message.parts.contains(&entry.part.id))
            .map(|entry| entry.part.id.clone())
            .collect();
        orphans.sort();
        message.parts.extend(orphans);
        self.index.insert(message.id.clone(), self.messages.len());
        self.messages.push(message);
        true
    }

    #[cfg(test)]
    pub fn open(&mut self, source: &dyn TranscriptSource) -> Result<(), String> {
        self.open_beside(source, &|_, _| false)
    }

    /// Replaces everything with `source`'s history. `in_use` tells whether another store shows a part
    /// with these signals.
    fn open_beside(&mut self, source: &dyn TranscriptSource, in_use: &dyn Fn(&str, PartSignals) -> bool) -> Result<(), String> {
        let snapshot = source.load()?;
        self.mirrors_live_session = source.mirrors_live_session();
        self.following = None;
        self.messages.clear();
        self.index.clear();
        let parts = std::mem::take(&mut self.parts);
        if let Some(session) = &self.session {
            self.left.retain(|(id, _)| *id != session.id);
            self.left.push_back((session.id.clone(), parts));
        }
        let back = self.left.iter().position(|(id, _)| *id == snapshot.session.id).and_then(|at| self.left.remove(at));
        while self.left.len() > LEFT_SESSIONS {
            self.left.pop_front();
        }
        self.busy = snapshot.busy;
        self.revert = snapshot.revert;
        self.revert_cut = snapshot.revert_cut;
        self.session = Some(snapshot.session);
        for (message, parts) in snapshot.messages {
            self.upsert_message(message);
            for part in parts {
                self.insert_part(part);
            }
        }
        for (id, entry) in back.map(|(_, parts)| parts).unwrap_or_default() {
            if let Some(signals) = entry.signals {
                self.hand_back(&id, signals, entry.lender, in_use(&id, signals));
            }
        }
        Ok(())
    }

    fn borrows_from(&self, owner: Owner) -> bool {
        self.parts.values().chain(self.left.iter().flat_map(|(_, parts)| parts.values())).any(|entry| entry.lender == Some(owner))
    }

    /// Forgets the session and its history, and hands back the owners it had: see [`close_in`].
    fn close(&mut self) -> Vec<Owner> {
        self.following = None;
        self.session = None;
        self.mirrors_live_session = false;
        self.messages.clear();
        self.index.clear();
        self.parts.clear();
        self.left.clear();
        self.writes.clear();
        self.busy = false;
        self.revert = None;
        self.revert_cut = None;
        let mut owners = std::mem::take(&mut self.kept);
        owners.extend(self.owner.take());
        owners
    }

    /// Applies `events` and tells the listeners what changed in structure.
    pub fn apply(&mut self, events: Vec<Event>) {
        let mut changes = Vec::new();
        let mut touched_messages: Vec<String> = Vec::new();
        for event in events {
            match event {
                Event::MessageUpdated(message) => {
                    let id = message.id.clone();
                    if self.upsert_message(message) && !touched_messages.contains(&id) {
                        touched_messages.push(id);
                    }
                }
                Event::MessagePatched { message_id, completed, finish, error } => {
                    if let Some(&at) = self.index.get(&message_id) {
                        let message = &mut self.messages[at];
                        if completed.is_some() {
                            message.completed = completed;
                        }
                        if finish.is_some() {
                            message.finish = finish;
                        }
                        if error.is_some() {
                            message.error = error;
                        }
                        if !touched_messages.contains(&message_id) {
                            touched_messages.push(message_id);
                        }
                    }
                }
                Event::MessageRemoved(message_id) => {
                    if let Some(at) = self.index.remove(&message_id) {
                        let message = self.messages.remove(at);
                        for id in &message.parts {
                            self.parts.remove(id);
                        }
                        for (index, message) in self.messages.iter().enumerate().skip(at) {
                            self.index.insert(message.id.clone(), index);
                        }
                        changes.push(TranscriptChange {
                            kind: "removed".into(),
                            message: Some(MessageShell { id: message_id.into(), ..Default::default() }),
                            ..Default::default()
                        });
                    }
                }
                Event::PartUpdated(part) => {
                    let id = part.id.clone();
                    if self.insert_part(part) {
                        self.queue_part(&mut changes, &id);
                    }
                }
                Event::PartsReplaced { message_id, parts } => {
                    if let Some(&at) = self.index.get(&message_id) {
                        let kept: Vec<String> = parts.iter().map(|part| part.id.clone()).collect();
                        for id in std::mem::take(&mut self.messages[at].parts) {
                            if !kept.contains(&id) {
                                self.parts.remove(&id);
                            }
                        }
                        for part in parts {
                            self.insert_part(part);
                        }
                        self.messages[at].parts = kept;
                        if !touched_messages.contains(&message_id) {
                            touched_messages.push(message_id);
                        }
                    }
                }
                Event::TextDelta { part_id, delta } => {
                    if let Some(entry) = self.parts.get_mut(&part_id) {
                        entry.part.text.push_str(&delta);
                        let first = !entry.part.live;
                        entry.part.live = true;
                        // A streaming answer takes its place among the steps
                        // once it shows something, so that moment is structure.
                        let appeared = !entry.shown && shows_live_text(&entry.part);
                        entry.shown |= appeared;
                        // A lead's Chat shows a hidden answer's UI block as soon as it closes.
                        let closed = delta.contains(['`', '~', '>']) && {
                            let blocks = super::ui_blocks::closed_blocks(&entry.part.text);
                            std::mem::replace(&mut entry.blocks, blocks) != blocks
                        };
                        if let Some(signals) = entry.signals {
                            let text = SharedString::from(entry.part.text.clone());
                            self.writes.push(Box::new(move || {
                                signals.text.set(text);
                                if first {
                                    signals.live.set(true);
                                }
                            }));
                        }
                        if appeared || closed {
                            self.queue_part(&mut changes, &part_id);
                        }
                    }
                }
                Event::ToolCalled { part_id, input, start } => {
                    self.update_tool(&mut changes, &part_id, |part| {
                        if let Some(tool) = part.tool.as_mut() {
                            tool.status = ToolStatus::Running;
                            tool.input = input;
                        }
                        part.started = Some(start);
                    });
                }
                Event::ToolProgress { part_id, metadata } => {
                    self.update_tool(&mut changes, &part_id, |part| {
                        if let Some(tool) = part.tool.as_mut() {
                            tool.metadata = metadata;
                        }
                    });
                }
                Event::ToolSettled { part_id, ok, output, printed, metadata, end } => {
                    self.update_tool(&mut changes, &part_id, |part| {
                        if let Some(tool) = part.tool.as_mut() {
                            tool.status = if ok { ToolStatus::Completed } else { ToolStatus::Error };
                            if let Some(metadata) = metadata {
                                tool.metadata = metadata;
                            }
                        }
                        part.text = match part.tool.as_ref() {
                            Some(tool) if !ok => super::model::failure_text(&tool.name, &tool.metadata, printed.as_deref(), &output),
                            _ => output,
                        };
                        part.ended = Some(end);
                    });
                }
                Event::Busy(busy) => {
                    if self.busy != busy {
                        self.busy = busy;
                        if !busy {
                            self.settle_live_parts(&mut changes);
                        }
                        changes.push(TranscriptChange { kind: "busy".into(), busy: Some(busy), ..Default::default() });
                    }
                }
            }
        }
        let messages: Vec<TranscriptChange> = touched_messages
            .iter()
            .filter_map(|id| self.index.get(id))
            .map(|&at| TranscriptChange { kind: "message".into(), message: Some(self.shell_of_message(&self.messages[at])), ..Default::default() })
            .collect();
        changes.splice(0..0, messages);
        if changes.is_empty() {
            return;
        }
        for (_, listener) in &self.listeners {
            listener.post(changes.clone());
        }
    }

    /// The owner of the store's signals and tasks, made with the graph
    /// entered.
    fn owner(&mut self) -> Owner {
        *self.owner.get_or_insert_with(|| nsh_core::element::create_root(|| ()).0)
    }

    fn is_user(&self, message_id: &str) -> bool {
        self.index.get(message_id).is_some_and(|&at| self.messages[at].role == Role::User)
    }

    fn queue_part(&self, changes: &mut Vec<TranscriptChange>, id: &str) {
        if let Some(entry) = self.parts.get(id) {
            let shell = shell_of_part(&entry.part, self.is_user(&entry.part.message_id));
            changes.retain(|change| change.part.as_ref().is_none_or(|part| part.id != shell.id));
            changes.push(TranscriptChange { kind: "part".into(), part: Some(shell), ..Default::default() });
        }
    }

    fn update_tool(&mut self, changes: &mut Vec<TranscriptChange>, part_id: &str, change: impl FnOnce(&mut Part)) {
        let Some(mut part) = self.parts.get(part_id).map(|entry| entry.part.clone()) else { return };
        change(&mut part);
        if self.insert_part(part) {
            self.queue_part(changes, part_id);
        }
    }

    /// Replaces the whole history with a page read: messages take the page's
    /// order, removed ones go, and matching parts keep their signals.
    fn replace_messages(&mut self, messages: Vec<(Message, Vec<Part>)>, busy: bool, revert: Option<String>, revert_cut: Option<String>, kind: &'static str) {
        let keep_parts: HashSet<String> =
            messages.iter().flat_map(|(_, parts)| parts.iter().map(|part| part.id.clone())).collect();
        self.parts.retain(|id, _| keep_parts.contains(id));
        self.messages.clear();
        self.index.clear();
        self.busy = busy;
        self.revert = revert;
        self.revert_cut = revert_cut;
        for (mut message, parts) in messages {
            message.parts = parts.iter().map(|part| part.id.clone()).collect();
            self.index.insert(message.id.clone(), self.messages.len());
            self.messages.push(message);
            for part in parts {
                self.insert_part(part);
            }
        }
        if self.listeners.is_empty() {
            return;
        }
        let mut changes = vec![TranscriptChange {
            kind: kind.into(),
            messages: Some(self.messages()),
            revert: self.revert_view(),
            ..Default::default()
        }];
        changes.push(TranscriptChange { kind: "busy".into(), busy: Some(busy), ..Default::default() });
        for (_, listener) in &self.listeners {
            listener.post(changes.clone());
        }
    }

    /// Once the session stops, nothing is still arriving.
    fn settle_live_parts(&mut self, changes: &mut Vec<TranscriptChange>) {
        let live: Vec<String> = self
            .parts
            .values()
            .filter(|entry| entry.part.live)
            .map(|entry| entry.part.id.clone())
            .collect();
        for id in live {
            if let Some(entry) = self.parts.get_mut(&id) {
                entry.part.live = false;
                if let Some(signals) = entry.signals {
                    self.writes.push(Box::new(move || signals.live.set(false)));
                }
            }
            self.queue_part(changes, &id);
        }
    }

    /// The signal writes `apply` held back.
    fn take_writes(&mut self) -> Vec<Box<dyn FnOnce()>> {
        std::mem::take(&mut self.writes)
    }

    /// Starts following `source`'s changes; the previous one stops.
    pub fn follow(&mut self, source: &dyn TranscriptSource) {
        self.following = None;
        let sink: Rc<dyn Fn(Vec<Event>)> = Rc::new(apply);
        let owner = self.owner();
        self.following = Some(owner.run(|| source.follow(sink)));
    }

    pub fn stop_following(&mut self) {
        self.following = None;
    }

    pub fn listen(&mut self, listener: Callback<Vec<TranscriptChange>>) -> u32 {
        self.next_listener += 1;
        self.listeners.push((self.next_listener, listener));
        self.next_listener
    }

    pub fn unlisten(&mut self, id: u32) {
        self.listeners.retain(|(listener, _)| *listener != id);
    }
}

/// Which part of the live transcript the data layer is mirroring.
#[derive(Debug, PartialEq)]
pub enum LiveUpdate {
    /// A changed suffix, as during streaming.
    Suffix,
    /// The whole history following an authoritative tail read or revert.
    Replace,
    /// The whole history after an older page was prepended.
    Prepend,
}

/// Mirrors the live data layer's messages into the store: each message's
/// structure and all its parts, as the engine already applied them.
pub fn apply_live(slot: Slot, messages: Vec<(Message, Vec<Part>)>, busy: bool, update: LiveUpdate, revert: Option<String>, revert_cut: Option<String>) {
    let replacement = match update {
        LiveUpdate::Suffix => None,
        LiveUpdate::Replace => Some("replace"),
        LiveUpdate::Prepend => Some("prepend"),
    };
    if let Some(kind) = replacement {
        let writes = {
            let store = store_of(slot);
            let mut store = store.borrow_mut();
            store.replace_messages(messages, busy, revert, revert_cut, kind);
            store.take_writes()
        };
        batch(|| {
            for write in writes {
                write();
            }
        });
        super::shown_text::tell_watchers();
        return;
    }
    let mut events = Vec::with_capacity(messages.len() * 2 + 1);
    for (message, parts) in messages {
        events.push(Event::MessageUpdated(message));
        for incoming in parts {
            let streamed = matches!(incoming.kind, PartKind::Text | PartKind::Reasoning);
            if streamed && incoming.live && let Some(old) = part_in(slot, &incoming.id) && old.live && incoming.text.starts_with(&old.text) {
                if incoming.text.len() > old.text.len() {
                    events.push(Event::TextDelta {
                        part_id: incoming.id.clone(),
                        delta: incoming.text[old.text.len()..].to_owned(),
                    });
                }
                if incoming.live != old.live {
                    events.push(Event::PartUpdated(incoming));
                }
                continue;
            }
            events.push(Event::PartUpdated(incoming));
        }
    }
    events.push(Event::Busy(busy));
    apply_in(slot, events);
}

/// Whether `slot`'s store shows the data layer's session `session`.
pub fn mirrors_live_session(slot: Slot, session: &str) -> bool {
    let store = store_of(slot);
    let store = store.borrow();
    store.mirrors_live_session && store.session.as_ref().is_some_and(|opened| opened.id == session)
}

/// How many messages `slot`'s store holds.
pub fn message_count(slot: Slot) -> usize {
    store_of(slot).borrow().messages.len()
}

/// Opens `source` in `slot`'s store. The signal writes wait for `write_opened`: a module call that answers
/// JS at once runs outside the reactive graph.
pub fn open_in(slot: Slot, source: &dyn TranscriptSource) -> Result<SessionShell, String> {
    let store = store_of(slot);
    let mut store = store.borrow_mut();
    store.open_beside(source, &|id, signals| {
        Slot::ALL.into_iter().filter(|&other| other != slot).any(|other| {
            store_of(other).borrow().parts.get(id).and_then(|entry| entry.signals).is_some_and(|used| used.text == signals.text)
        })
    })?;
    store.session().ok_or_else(|| "no session".to_owned())
}

/// Writes the signals that opening a session held back, with the stores released.
pub fn write_opened() {
    let writes: Vec<_> = Slot::ALL.into_iter().flat_map(|slot| store_of(slot).borrow_mut().take_writes()).collect();
    batch(|| {
        for write in writes {
            write();
        }
    });
    super::shown_text::tell_watchers();
}

/// Applies `events` to the app's store, then writes the signals they
/// changed in one batch, with the store released.
pub fn apply(events: Vec<Event>) {
    apply_in(Slot::Main, events);
}

fn apply_in(slot: Slot, events: Vec<Event>) {
    let writes = {
        let store = store_of(slot);
        let mut store = store.borrow_mut();
        store.apply(events);
        store.take_writes()
    };
    batch(|| {
        for write in writes {
            write();
        }
    });
    super::shown_text::tell_watchers();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::transcript::source::{Snapshot, snapshot_from_json};
    use serde_json::json;

    struct Fixed(Snapshot);

    impl TranscriptSource for Fixed {
        fn load(&self) -> Result<Snapshot, String> {
            Ok(self.0.clone())
        }
        fn follow(&self, _sink: Rc<dyn Fn(Vec<Event>)>) -> Following {
            Following::idle()
        }
    }

    fn history() -> Fixed {
        Fixed(
            snapshot_from_json(&json!({
                "session": { "id": "ses_1", "title": "t", "directory": "/p" },
                "messages": [
                    { "info": { "id": "msg_1", "role": "user", "time": { "created": 1 } },
                      "parts": [{ "id": "prt_1", "messageID": "msg_1", "type": "text", "text": "Hi" }] },
                    { "info": { "id": "msg_2", "role": "assistant", "time": { "created": 2 } },
                      "parts": [{ "id": "prt_2", "messageID": "msg_2", "type": "text", "text": "", "time": { "start": 2 } }] }
                ]
            }))
            .unwrap(),
        )
    }

    #[test]
    fn staged_revert_keeps_parts_and_unrevert_shows_the_same_history() {
        let history = history();
        let mut store = Store::default();
        store.open(&history).unwrap();
        let before = store.messages();

        store.replace_messages(history.0.messages.clone(), false, Some("msg_1".into()), None, "replace");
        assert!(store.messages().is_empty());
        assert!(store.parts.contains_key("prt_2"));
        let revert = store.revert_view().unwrap();
        assert_eq!(revert.message_id.as_ref(), "msg_1");
        assert_eq!(revert.prompts.len(), 1);
        assert_eq!(revert.prompts[0].text.as_ref(), "Hi");

        store.replace_messages(history.0.messages, false, None, None, "replace");
        assert_eq!(store.messages(), before);
        assert!(store.revert_view().is_none());
    }

    #[test]
    fn a_file_that_comes_after_its_prompt_revises_the_drawn_text() {
        let runtime = nsh_core::element::Runtime::default();
        let _entered = runtime.enter();
        let mut store = Store::default();
        store.open(&history()).unwrap();
        let owner = store.owner();
        let signals = owner.run(|| PartSignals { text: signal(SharedString::from("Hi")), live: signal(false), revision: signal(0_u32) });
        store.parts.get_mut("prt_1").unwrap().signals = Some(signals);
        store.take_writes();
        let mut file = store.parts["prt_1"].part.clone();
        file.id = "prt_file".into();
        file.kind = PartKind::File;
        store.insert_part(file);
        for write in store.take_writes() {
            write();
        }
        assert_eq!(signals.revision.get_untracked(), 1);
    }

    #[test]
    fn prompt_texts_hold_each_shown_prompt_whole() {
        let long = "word ".repeat(80);
        let mut store = Store::default();
        store.open(&Fixed(
            snapshot_from_json(&json!({
                "session": { "id": "ses_1", "title": "t", "directory": "/p" },
                "messages": [
                    { "info": { "id": "msg_1", "role": "user", "time": { "created": 1 } },
                      "parts": [
                          { "id": "prt_1", "messageID": "msg_1", "type": "text", "text": long },
                          { "id": "prt_1b", "messageID": "msg_1", "type": "text", "text": "tail" }
                      ] },
                    { "info": { "id": "msg_2", "role": "assistant", "time": { "created": 2 } },
                      "parts": [{ "id": "prt_2", "messageID": "msg_2", "type": "text", "text": "answer" }] }
                ]
            }))
            .unwrap(),
        ))
        .unwrap();
        let texts = store.prompt_texts();
        assert_eq!(texts.len(), 1);
        assert_eq!(texts[0].id.as_ref(), "msg_1");
        assert_eq!(texts[0].text.as_ref(), format!("{long}\ntail"));
    }

    #[test]
    fn staged_revert_lists_subagent_reports_by_title_and_no_other_notice() {
        let report = |source: &str| json!({ "text": "Done", "description": "Look at the parser",
            "metadata": { "source": source, "childID": "ses_2", "state": "completed" } }).to_string();
        let mut messages = history().0.messages;
        for (id, source) in [("msg_3", "subagent"), ("msg_4", "shell")] {
            let mut message = messages[1].0.clone();
            message.id = id.into();
            message.role = Role::Notice;
            message.parts.clear();
            message.notice = Some(report(source));
            messages.push((message, Vec::new()));
        }
        let mut store = Store::default();
        store.open(&history()).unwrap();
        store.replace_messages(messages, false, Some("msg_3".into()), None, "replace");
        let prompts = store.revert_view().unwrap().prompts;
        assert_eq!(prompts.len(), 1);
        assert_eq!(prompts[0].id.as_ref(), "msg_3");
        assert_eq!(prompts[0].text.as_ref(), "Look at the parser");
    }

    #[test]
    fn unresolved_revert_preserves_visible_history_without_listing_it_as_staged() {
        let history = history();
        let mut store = Store::default();
        store.open(&history).unwrap();
        let before = store.messages();

        store.replace_messages(history.0.messages, false, Some("missing-marker".into()), None, "replace");

        assert_eq!(store.messages(), before);
        assert!(store.revert_view().unwrap().prompts.is_empty());
    }

    #[test]
    fn committed_revert_replaces_the_tail_and_its_parts() {
        let history = history();
        let mut store = Store::default();
        store.open(&history).unwrap();
        store.replace_messages(history.0.messages.clone(), false, Some("msg_context".into()), Some("msg_2".into()), "replace");
        assert_eq!(store.messages().len(), 1);
        store.replace_messages(history.0.messages.into_iter().take(1).collect(), false, None, None, "replace");
        assert_eq!(store.messages().len(), 1);
        assert!(!store.parts.contains_key("prt_2"));
        assert!(store.revert_view().is_none());
    }

    #[test]
    fn closing_lets_go_of_the_parts_and_their_owner() {
        use std::sync::{
            Arc,
            atomic::{AtomicBool, Ordering},
        };

        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
        let disposed = Arc::new(AtomicBool::new(false));
        let mut registry = Registry::new();
        registry.setup({
            let disposed = Arc::clone(&disposed);
            move || {
                let slot = Slot::Side(Place::Btw);
                let shared = store_of(slot);
                shared.borrow_mut().open(&history()).unwrap();
                let first = shared.borrow_mut().owner();
                first.run(|| {
                    let disposed = Arc::clone(&disposed);
                    nsh_core::element::cleanup(move || disposed.store(true, Ordering::Relaxed));
                });
                close_in(slot);
                let mut store = shared.borrow_mut();
                assert!(store.owner.is_none());
                assert!(store.parts.is_empty() && store.session().is_none());
                store.open(&history()).unwrap();
                let second = store.owner();
                assert!(first != second, "a reopened store makes a fresh owner");
            }
        });
        core.set_components(registry);
        assert!(!disposed.load(Ordering::Relaxed));
        let _ = core.commit();
        assert!(disposed.load(Ordering::Relaxed));
    }

    #[test]
    fn a_part_shown_in_two_places_stays_live_when_the_one_that_made_its_signals_goes() {
        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
        let mut registry = Registry::new();
        registry.setup(|| {
            let (btw, panel) = (Slot::Side(Place::Btw), Slot::Side(Place::Panel));
            open_in(btw, &history()).unwrap();
            let made = part_signals("prt_1").unwrap();
            open_in(panel, &history()).unwrap();
            let signals = part_signals("prt_1").unwrap();
            assert!(made.text == signals.text, "both places read one set of signals");

            close_in(btw);
            assert_eq!(store_of(panel).borrow().kept.len(), 1, "the panel keeps the owner its rows use");
            let mut part = part("prt_1").unwrap();
            part.text = "Still written".into();
            apply_in(panel, vec![Event::PartUpdated(part)]);
            assert_eq!(signals.text.get_untracked().as_ref(), "Still written");

            close_in(panel);
            assert!(store_of(panel).borrow().kept.is_empty());
        });
        core.set_components(registry);
        let _ = core.commit();
    }

    #[test]
    fn a_place_that_returns_with_older_text_leaves_the_one_still_showing_the_part_alone() {
        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
        let mut registry = Registry::new();
        registry.setup(|| {
            let (btw, panel) = (Slot::Side(Place::Btw), Slot::Side(Place::Panel));
            let say = |slot: Slot, text: &str, live: bool| {
                let part = Part { text: text.into(), live, ..part("prt_1").unwrap() };
                apply_in(slot, vec![Event::PartUpdated(part)]);
            };
            for (stays, leaves) in [(Slot::Main, panel), (btw, panel), (panel, btw), (panel, Slot::Main)] {
                let case = format!("{stays:?} stays, {leaves:?} returns");
                open_in(stays, &history()).unwrap();
                open_in(leaves, &history()).unwrap();
                write_opened();
                let signals = part_signals("prt_1").unwrap();
                let parked = history();
                let mut other = history();
                other.0.session.id = "ses_other".into();
                other.0.messages.clear();
                open_in(leaves, &other).unwrap();
                write_opened();
                say(stays, "Further along", true);

                open_in(leaves, &parked).unwrap();
                write_opened();
                assert_eq!(signals.text.get_untracked().as_ref(), "Further along", "{case}");
                assert!(signals.live.get_untracked(), "{case}");

                say(leaves, "Read again", false);
                assert_eq!(signals.text.get_untracked().as_ref(), "Read again", "{case}");
                assert!(part_signals("prt_1").unwrap().text == signals.text, "{case}");
                close_in(leaves);
                close_in(stays);
            }
        });
        core.set_components(registry);
        let _ = core.commit();
    }

    #[test]
    fn a_delta_changes_only_the_text_signal() {
        let runtime = nsh_core::element::Runtime::default();
        let _entered = runtime.enter();
        let mut store = Store::default();
        store.open(&history()).unwrap();
        let owner = store.owner();
        let part = store.parts.get_mut("prt_2").unwrap();
        part.signals = Some(owner.run(|| PartSignals { text: signal(SharedString::from("")), live: signal(false), revision: signal(0_u32) }));
        let signals = part.signals.unwrap();
        store.apply(vec![Event::TextDelta { part_id: "prt_2".into(), delta: "Hel".into() }]);
        store.apply(vec![Event::TextDelta { part_id: "prt_2".into(), delta: "lo".into() }]);
        for write in store.take_writes() {
            write();
        }
        assert_eq!(signals.text.get_untracked().as_ref(), "Hello");
        assert_eq!(signals.revision.get_untracked(), 0);
        assert_eq!(store.messages()[1].parts[0].kind.as_ref(), "text");
    }

    fn text_part(id: &str, message: &str, text: &str) -> Part {
        crate::transcript::model::part_from_json(&json!({ "id": id, "messageID": message, "type": "text", "text": text })).unwrap()
    }

    fn assistant(id: &str) -> Message {
        crate::transcript::model::message_from_json(&json!({ "id": id, "role": "assistant", "time": { "created": 3 } })).unwrap()
    }

    #[test]
    fn finalized_correction_invalidates_the_part_shell_at_the_same_end_time() {
        let mut old = text_part("answer", "step", "Old title");
        old.ended = Some(50.0);
        let mut corrected = old.clone();
        corrected.text = "New title".into();
        assert_ne!(super::shell_of_part(&old, false), super::shell_of_part(&corrected, false));
        old.live = true;
        corrected.live = true;
        assert_eq!(super::shell_of_part(&old, false), super::shell_of_part(&corrected, false));
    }

    #[test]
    fn a_part_before_its_message_joins_it() {
        let mut store = Store::default();
        store.open(&history()).unwrap();
        store.apply(vec![Event::PartUpdated(text_part("prt_9", "msg_9", "early")), Event::MessageUpdated(assistant("msg_9"))]);
        assert_eq!(store.messages()[2].parts.len(), 1);
    }

    #[test]
    fn replaced_parts_keep_their_signals() {
        let runtime = nsh_core::element::Runtime::default();
        let _entered = runtime.enter();
        let mut store = Store::default();
        store.open(&history()).unwrap();
        let owner = store.owner();
        let part = store.parts.get_mut("prt_2").unwrap();
        part.signals = Some(owner.run(|| PartSignals { text: signal(SharedString::from("")), live: signal(false), revision: signal(0_u32) }));
        let signals = part.signals.unwrap();
        store.apply(vec![Event::PartsReplaced { message_id: "msg_2".into(), parts: vec![text_part("prt_2", "msg_2", "NEW")] }]);
        for write in store.take_writes() {
            write();
        }
        assert_eq!(signals.text.get_untracked().as_ref(), "NEW");
    }

    #[test]
    fn a_left_sessions_parts_stay_readable_and_come_back_with_their_new_text() {
        let runtime = nsh_core::element::Runtime::default();
        let _entered = runtime.enter();
        let named = |id: &str, text: &str| {
            let mut history = history();
            history.0.session.id = id.into();
            history.0.messages = vec![(assistant("msg_a"), vec![text_part("prt_a", "msg_a", text)])];
            history
        };
        let mut store = Store::default();
        store.open(&named("ses_a", "Old")).unwrap();
        let owner = store.owner();
        let signals = owner.run(|| PartSignals { text: signal(SharedString::from("Old")), live: signal(false), revision: signal(0_u32) });
        store.parts.get_mut("prt_a").unwrap().signals = Some(signals);
        let mut other = history();
        other.0.session.id = "ses_b".into();
        store.open(&other).unwrap();
        assert_eq!(store.entry("prt_a").unwrap().part.text, "Old");
        assert_eq!(store.messages().len(), 2);
        store.open(&named("ses_a", "New")).unwrap();
        for write in store.take_writes() {
            write();
        }
        assert_eq!(signals.text.get_untracked().as_ref(), "New");
        for id in ["ses_b", "ses_c", "ses_d", "ses_e"] {
            other.0.session.id = id.into();
            store.open(&other).unwrap();
        }
        assert!(store.entry("prt_a").is_none());
    }

    #[test]
    fn new_messages_are_reported_in_order() {
        let mut store = Store::default();
        store.open(&history()).unwrap();
        let user = crate::transcript::model::message_from_json(&json!({ "id": "msg_7", "role": "user", "time": { "created": 7 } })).unwrap();
        store.apply(vec![Event::MessageUpdated(user), Event::MessageUpdated(assistant("msg_8"))]);
        let ids: Vec<String> = store.messages().iter().map(|m| m.id.to_string()).collect();
        assert_eq!(&ids[2..], ["msg_7", "msg_8"]);
    }

    fn running_shell(output: &str) -> Part {
        crate::transcript::model::part_from_json(&json!({
            "id": "prt_9", "messageID": "msg_2", "type": "tool", "tool": "bash",
            "state": { "status": "running", "input": { "command": "make" }, "output": output, "time": { "start": 4 } }
        }))
        .unwrap()
    }

    #[test]
    fn a_running_tool_output_changes_no_structure() {
        let runtime = nsh_core::element::Runtime::default();
        let _entered = runtime.enter();
        let mut store = Store::default();
        store.open(&history()).unwrap();
        assert!(store.insert_part(running_shell("a")));
        let owner = store.owner();
        let entry = store.parts.get_mut("prt_9").unwrap();
        entry.signals = Some(owner.run(|| PartSignals { text: signal(SharedString::from("a")), live: signal(false), revision: signal(0_u32) }));
        let signals = entry.signals.unwrap();
        assert!(!store.insert_part(running_shell("a\nb\nc")));
        for write in store.take_writes() {
            write();
        }
        assert_eq!(signals.text.get_untracked().as_ref(), "a\nb\nc");
        assert_eq!(signals.revision.get_untracked(), 0);
    }

    #[test]
    fn a_call_can_move_to_the_background_while_its_command_or_subagent_runs() {
        let can = |tool: &str, status: &str, metadata: serde_json::Value| {
            let part = crate::transcript::model::part_from_json(&json!({
                "id": "prt_9", "messageID": "msg_2", "type": "tool", "tool": tool,
                "state": { "status": status, "input": {}, "metadata": metadata, "time": { "start": 4 } }
            }))
            .unwrap();
            shell_of_part(&part, false).can_background
        };
        assert_eq!(can("shell", "running", json!({})), Some(true));
        assert_eq!(can("subagent", "running", json!({})), Some(true));
        assert_eq!(can("shell", "pending", json!({})), None);
        assert_eq!(can("shell", "completed", json!({ "status": "running", "shellID": "sh_1" })), None);
        assert_eq!(can("read", "running", json!({ "shellID": "sh_1" })), None);
        let calls = |tool: &str, status: &str| json!({ "toolCalls": [{ "tool": "read", "status": "running" }, { "tool": tool, "status": status }] });
        assert_eq!(can("execute", "running", json!({})), None);
        assert_eq!(can("execute", "running", calls("tools.shell", "running")), Some(true));
        assert_eq!(can("execute", "running", calls("subagent:2", "running")), Some(true));
        assert_eq!(can("execute", "running", calls("shell", "completed")), None);
        assert_eq!(can("execute", "running", json!({ "shellID": "sh_1" })), Some(true));
        assert_eq!(can("execute", "running", json!({ "status": "running", "sessionID": "ses_2" })), Some(true));
        assert_eq!(can("execute", "running", json!({ "sessionID": "ses_2" })), None);
    }

    #[test]
    fn a_script_starting_a_command_is_a_structural_change() {
        let runtime = nsh_core::element::Runtime::default();
        let _entered = runtime.enter();
        let mut store = Store::default();
        store.open(&history()).unwrap();
        let script = |metadata: serde_json::Value| {
            crate::transcript::model::part_from_json(&json!({
                "id": "prt_9", "messageID": "msg_2", "type": "tool", "tool": "execute",
                "state": { "status": "running", "input": { "code": "x" }, "metadata": metadata, "time": { "start": 4 } }
            }))
            .unwrap()
        };
        assert!(store.insert_part(script(json!({}))));
        assert!(!store.insert_part(script(json!({ "status": "running" }))));
        assert!(store.insert_part(script(json!({ "status": "running", "shellID": "sh_1" }))));
        assert!(!store.insert_part(script(json!({ "status": "running", "shellID": "sh_1", "output": "x" }))));
        assert!(store.insert_part(script(json!({ "status": "running" }))));
    }

    #[test]
    fn a_command_learning_its_shell_is_a_structural_change() {
        let runtime = nsh_core::element::Runtime::default();
        let _entered = runtime.enter();
        let mut store = Store::default();
        store.open(&history()).unwrap();
        let command = |metadata: serde_json::Value| {
            crate::transcript::model::part_from_json(&json!({
                "id": "prt_9", "messageID": "msg_2", "type": "tool", "tool": "shell",
                "state": { "status": "running", "input": { "command": "x" }, "metadata": metadata, "time": { "start": 4 } }
            }))
            .unwrap()
        };
        assert!(store.insert_part(command(json!({}))));
        assert!(store.insert_part(command(json!({ "shellID": "sh_1" }))));
        assert!(!store.insert_part(command(json!({ "shellID": "sh_1", "output": "x" }))));
    }

    #[test]
    fn a_view_that_asked_before_its_part_arrived_gets_the_text() {
        let runtime = nsh_core::element::Runtime::default();
        let _entered = runtime.enter();
        let signals = computed(|| part_signals("prt_early"));
        assert!(signals.get_untracked().is_none());
        let part = text_part("prt_early", "msg_1", "Hello");
        apply(vec![Event::PartUpdated(part)]);
        assert_eq!(signals.get_untracked().expect("the part").text.get_untracked().as_ref(), "Hello");
    }

    #[test]
    fn a_streaming_answer_joins_the_steps_once_it_shows_something() {
        let runtime = nsh_core::element::Runtime::default();
        let _entered = runtime.enter();
        let mut store = Store::default();
        store.open(&history()).unwrap();
        let mut live = text_part("prt_2", "msg_2", "");
        live.live = true;
        store.insert_part(live);
        let seen = |store: &Store| shell_of_part(&store.parts["prt_2"].part, false).has_visible_text;
        assert_eq!(seen(&store), Some(false));
        store.apply(vec![Event::TextDelta { part_id: "prt_2".into(), delta: "Let me look".into() }]);
        assert_eq!(seen(&store), Some(false));
        assert!(!store.parts["prt_2"].shown);
        store.apply(vec![Event::TextDelta { part_id: "prt_2".into(), delta: " first.\n\nNext".into() }]);
        assert_eq!(seen(&store), Some(true));
        assert!(store.parts["prt_2"].shown);
    }

    #[test]
    fn idle_ends_live_text() {
        let runtime = nsh_core::element::Runtime::default();
        let _entered = runtime.enter();
        let mut store = Store::default();
        store.open(&history()).unwrap();
        store.apply(vec![Event::Busy(true), Event::TextDelta { part_id: "prt_2".into(), delta: "x".into() }]);
        assert!(store.parts["prt_2"].part.live);
        store.apply(vec![Event::Busy(false)]);
        assert!(!store.parts["prt_2"].part.live);
    }
}
