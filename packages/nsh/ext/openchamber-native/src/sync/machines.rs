//! The machines a hub reaches, as packages/ui's nodes store takes them.
//!
//! The server is the only source: the `nodes` of the first page of the
//! global session list (all machines, read when the event stream opens or
//! comes back), the same field of a machine's head
//! read (`x-openchamber-machine-head`, one machine), and
//! `openchamber:node-stream` on the event stream (a machine's own stream
//! connected or dropped, or a hint that its list changed). Nothing here
//! makes a mark up: a read that fails, or an answer without `nodes` (a
//! server whose policy turned machines off), leaves what TSX has.
//!
//! TSX reads [`MachineFeed`]: the last [`RING`] updates, each with a
//! sequence number that only grows. A reader applies the updates after the
//! last one it applied; one that finds a hole asks [`Machines::refresh`]
//! for a full read and waits for it (`src/state/machines-bridge.ts`).
//!
//! Every read and every stream note takes a tick when it starts. A read
//! that finishes after a newer one of the same reach is dropped. A global
//! read replaces every machine, so when a head read or a stream note newer
//! than it is already applied, the same feed write repeats them after the
//! global one: the store never shows a machine back online from an answer
//! older than its last note.

use std::collections::{HashMap, VecDeque};
use std::time::Duration;

use nsh_core::prelude::*;
use serde_json::Value;

use super::connection::{Here, PerLine};
use super::{publish, shared, with_store};

/// How many updates the feed keeps for a reader that fell behind.
pub(crate) const RING: usize = 64;
/// The first page of the global list, as packages/ui's first load reads it
/// (`PAGE_SIZE`): its marks' `partial` and `clipped` depend on the page.
const GLOBAL_PATH: &str = "/api/session?parentID=null&order=desc&limit=500";
/// A machine's head read, as packages/ui's `readGlobalHead` with a machine.
const HEAD_PATH: &str = "/api/session?parentID=null&order=desc&limit=100";
const READ_ATTEMPTS: u32 = 3;

/// One change to the machines.
#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct MachineUpdate {
    /// Its place in the feed; grows by one per update for the whole process.
    pub seq: f64,
    /// When the read or note it comes from started; a reader that asked for
    /// a full read waits for a `global` update at or after the tick it got.
    pub tick: f64,
    /// `global` (every machine), `head` (one machine), `stream` (a
    /// machine's own stream connected or dropped) or `failed` (a global read
    /// changed nothing: it failed, or the answer had no `nodes`).
    pub kind: String,
    /// The machine, for `head` and `stream`.
    pub node_id: String,
    /// `connected` or `disconnected`, for `stream`.
    pub status: String,
    /// The server's `nodes` as JSON text, for `global` and `head` (an array
    /// of one there); packages/ui's `parseNodeMarks` reads it.
    pub marks: String,
}

/// The last updates, and the server they came from.
#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct MachineFeed {
    /// The connection's base URL, as `Data.connect` was given it.
    pub base: String,
    /// Highest completed full-read tick, even after its update rolls out.
    pub settled: f64,
    /// The last [`RING`] updates, oldest first.
    pub items: Vec<MachineUpdate>,
}

/// What a finished read or a stream event asks for next.
#[derive(Debug, Default, PartialEq)]
pub(crate) struct Next {
    /// Machines whose head to read.
    pub heads: Vec<String>,
}

#[derive(Clone)]
struct Applied {
    tick: u64,
    update: MachineUpdate,
}

/// The ordering rules, without I/O.
#[derive(Default)]
pub(crate) struct Core {
    tick: u64,
    seq: u64,
    ring: VecDeque<MachineUpdate>,
    global: u64,
    settled: u64,
    heads: HashMap<String, Applied>,
    notes: HashMap<String, Applied>,
}

impl Core {
    /// A tick for a read or a note that starts now.
    pub fn start(&mut self) -> u64 {
        self.tick += 1;
        self.tick
    }

    pub fn items(&self) -> Vec<MachineUpdate> {
        self.ring.iter().cloned().collect()
    }

    fn push(&mut self, tick: u64, mut update: MachineUpdate) -> MachineUpdate {
        self.seq += 1;
        update.seq = self.seq as f64;
        update.tick = tick as f64;
        if self.ring.len() == RING {
            self.ring.pop_front();
        }
        self.ring.push_back(update.clone());
        update
    }

    /// `openchamber:node-stream`, as packages/ui's `followNodeStream`: a
    /// note for `connected` and `disconnected`, and a head read unless the
    /// stream dropped or says it was never ready.
    pub fn stream(&mut self, data: &Value) -> Next {
        let Some(node) = data["nodeId"].as_str().filter(|id| is_node_id(id)) else { return Next::default() };
        let state = data["state"].as_str().unwrap_or("");
        if state == "list" {
            return Next { heads: vec![node.to_owned()] };
        }
        if !matches!(state, "connected" | "disconnected" | "gap") {
            return Next::default();
        }
        if state != "gap" {
            let tick = self.start();
            let update = MachineUpdate { kind: "stream".into(), node_id: node.into(), status: state.into(), ..MachineUpdate::default() };
            let pushed = self.push(tick, update);
            self.notes.insert(node.to_owned(), Applied { tick, update: pushed });
        }
        if state == "disconnected" || data["wasReady"].as_bool() == Some(false) {
            return Next::default();
        }
        Next { heads: vec![node.to_owned()] }
    }

    /// A global read that started at `tick` answered `nodes` (`None`: it
    /// failed, or the answer had no `nodes`).
    pub fn global(&mut self, tick: u64, nodes: Option<&Value>) -> Next {
        self.settled = self.settled.max(tick);
        if tick <= self.global {
            return Next::default();
        }
        let Some(nodes) = nodes.and_then(Value::as_array) else {
            self.push(tick, MachineUpdate { kind: "failed".into(), ..MachineUpdate::default() });
            return Next::default();
        };
        self.global = tick;
        let marks = Value::Array(nodes.clone()).to_string();
        self.push(tick, MachineUpdate { kind: "global".into(), marks, ..MachineUpdate::default() });
        self.heads.retain(|_, applied| applied.tick > tick);
        self.notes.retain(|_, applied| applied.tick > tick);
        let mut newer: Vec<Applied> = self.heads.values().chain(self.notes.values()).cloned().collect();
        newer.sort_by_key(|applied| applied.tick);
        for applied in newer {
            self.push(applied.tick, applied.update);
        }
        let heads = nodes
            .iter()
            .filter(|node| node["clipped"].as_bool() == Some(true))
            .filter_map(|node| node["id"].as_str().filter(|id| is_node_id(id)).map(str::to_owned))
            .collect();
        Next { heads }
    }

    /// A head read of `node` that started at `tick` answered `nodes`.
    pub fn head(&mut self, node: &str, tick: u64, nodes: Option<&Value>) {
        let Some(mark) = nodes.and_then(Value::as_array).and_then(|all| all.iter().find(|mark| mark["id"].as_str() == Some(node))) else { return };
        if tick <= self.global || self.heads.get(node).is_some_and(|applied| applied.tick >= tick) {
            return;
        }
        let update = MachineUpdate { kind: "head".into(), node_id: node.into(), marks: Value::Array(vec![mark.clone()]).to_string(), ..MachineUpdate::default() };
        let pushed = self.push(tick, update);
        self.heads.insert(node.to_owned(), Applied { tick, update: pushed });
        if let Some(note) = self.notes.get(node).filter(|note| note.tick > tick).cloned() {
            self.push(note.tick, note.update);
        }
    }
}

/// A machine's id: twelve lower-case hex digits, as packages/ui checks it.
fn is_node_id(id: &str) -> bool {
    id.len() == 12 && id.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

thread_local! {
    static CORE: PerLine<Core> = PerLine::default();
}

/// Empties what this window showed of the machines of the server it left.
pub(super) fn forget_window() {
    let settled = with_core(|core| core.settled as f64);
    shared::<MachineFeed>().set(MachineFeed { settled, ..MachineFeed::default() });
}

pub(super) fn forget_connection(number: u64) {
    CORE.forget(number);
}

/// Ticks and sequence numbers grow across servers, for a window that goes from one to another.
fn with_core<R>(f: impl FnOnce(&mut Core) -> R) -> R {
    thread_local!(static LAST: std::cell::Cell<(u64, u64)> = const { std::cell::Cell::new((0, 0)) });
    CORE.with_borrow_mut(|core| {
        let (tick, seq) = LAST.get();
        (core.tick, core.seq) = (tick, seq);
        let answer = f(core);
        LAST.set((core.tick, core.seq));
        answer
    })
}

/// Writes the feed after `f` changed the core, and starts the reads it asks for.
fn update(f: impl FnOnce(&mut Core) -> Next) {
    let (next, items, settled) = with_core(|core| {
        let next = f(core);
        (next, core.items(), core.settled as f64)
    });
    let base = with_store(|store| store.server.base.clone()).unwrap_or_default();
    publish(MachineFeed { base, items, settled });
    for node in next.heads {
        read_head(node);
    }
}

/// The `nodes` of an answer: `None` for a failed read or an answer without them.
fn nodes_of(answer: crate::routes::RouteAnswer) -> Option<Value> {
    if !(200..300).contains(&answer.status) {
        return None;
    }
    let mut body: Value = serde_json::from_slice(&answer.body).ok()?;
    let nodes = body.get_mut("nodes")?.take();
    nodes.is_array().then_some(nodes)
}

async fn read(path: &'static str, machine: Option<String>) -> Option<Value> {
    let server = with_store(|store| store.server.clone())?;
    let headers: Vec<(String, String)> = machine.into_iter().map(|id| ("x-openchamber-machine-head".to_owned(), id)).collect();
    for attempt in 0..READ_ATTEMPTS {
        if attempt > 0 {
            timer(Duration::from_millis(500)).await;
        }
        let answer = crate::routes::send_route(server.clone(), "GET", path.to_owned(), headers.clone(), None).await;
        if let Some(nodes) = answer.ok().and_then(nodes_of) {
            return Some(nodes);
        }
    }
    None
}

/// Reads every machine again; returns the read's tick.
pub(crate) fn read_global() -> u64 {
    let tick = with_core(Core::start);
    super::connection::spawn_shared(async move {
        let nodes = read(GLOBAL_PATH, None).await;
        update(|core| core.global(tick, nodes.as_ref()));
    });
    tick
}

fn read_head(node: String) {
    let tick = with_core(Core::start);
    super::connection::spawn_shared(async move {
        let nodes = read(HEAD_PATH, Some(node.clone())).await;
        update(|core| {
            core.head(&node, tick, nodes.as_ref());
            Next::default()
        });
    });
}

/// An event of the stream; only `openchamber:node-stream` concerns machines.
pub(crate) fn event(ty: &str, data: &Value) {
    if ty == "openchamber:node-stream" {
        update(|core| core.stream(data));
    }
}

/// The machines of the connected hub, for packages/ui's nodes store.
#[module]
pub struct Machines;

#[module]
impl Machines {
    /// The last updates; see the module's documentation for how to read them.
    pub fn feed(_cx: &mut ModuleCx) -> Signal<MachineFeed> {
        shared::<MachineFeed>()
    }

    /// Reads every machine again, for a reader that missed updates. Returns
    /// the read's tick: the `global` update with this tick or a later one is
    /// a full state again. Nothing is read before `Data.connect`.
    pub fn refresh(_cx: &mut ModuleCx) -> f64 {
        if with_store(|_| ()).is_none() {
            return 0.0;
        }
        read_global() as f64
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const A: &str = "0123456789ab";
    const B: &str = "abcdef012345";

    fn kinds(core: &Core) -> Vec<(String, String, String)> {
        core.items().into_iter().map(|u| (u.kind, u.node_id, u.status)).collect()
    }

    #[test]
    fn a_global_answer_replaces_and_a_failed_or_missing_one_changes_nothing() {
        let mut core = Core::default();
        let t = core.start();
        core.global(t, None);
        let t = core.start();
        core.global(t, Some(&json!({ "not": "an array" })));
        assert_eq!(kinds(&core).iter().map(|k| k.0.as_str()).collect::<Vec<_>>(), ["failed", "failed"]);
        assert!(core.items().iter().all(|u| u.marks.is_empty()));
        let t = core.start();
        core.global(t, Some(&json!([])));
        assert_eq!(core.items()[2].marks, "[]");
        assert_eq!(core.items()[2].seq, 3.0);
        assert_eq!(core.items()[2].tick, t as f64);
        let older = t - 1;
        core.global(older, None);
        assert_eq!(core.items().len(), 3);
    }

    #[test]
    fn an_older_global_finishing_last_is_dropped() {
        let mut core = Core::default();
        let old = core.start();
        let new = core.start();
        core.global(new, Some(&json!([{ "id": A, "reach": "online" }])));
        core.global(old, Some(&json!([{ "id": A, "reach": "unreachable" }])));
        assert_eq!(core.items().len(), 1);
        assert!(core.items()[0].marks.contains("online"));
    }

    #[test]
    fn a_late_global_repeats_a_newer_note_and_head_after_itself_in_tick_order() {
        let mut core = Core::default();
        let global = core.start();
        let head = core.start();
        core.head(A, head, Some(&json!([{ "id": A, "reach": "online", "name": "head" }])));
        core.stream(&json!({ "nodeId": B, "state": "disconnected" }));
        core.global(global, Some(&json!([{ "id": A, "reach": "checking" }, { "id": B, "reach": "online" }])));
        let tail: Vec<_> = kinds(&core).into_iter().skip(2).collect();
        assert_eq!(tail, [
            ("global".into(), "".into(), "".into()),
            ("head".into(), A.into(), "".into()),
            ("stream".into(), B.into(), "disconnected".into()),
        ]);
        let seqs: Vec<f64> = core.items().iter().map(|u| u.seq).collect();
        assert_eq!(seqs, [1.0, 2.0, 3.0, 4.0, 5.0]);
    }

    #[test]
    fn a_global_newer_than_a_note_lets_it_go() {
        let mut core = Core::default();
        core.stream(&json!({ "nodeId": A, "state": "disconnected" }));
        let global = core.start();
        core.global(global, Some(&json!([{ "id": A, "reach": "unreachable" }])));
        assert_eq!(kinds(&core).last().unwrap().0, "global");
        let later = core.start();
        core.global(later, Some(&json!([{ "id": A, "reach": "online" }])));
        assert_eq!(kinds(&core).last().unwrap().0, "global");
    }

    #[test]
    fn a_head_older_than_the_last_global_or_head_of_its_machine_is_dropped() {
        let mut core = Core::default();
        let old_head = core.start();
        let global = core.start();
        core.global(global, Some(&json!([])));
        core.head(A, old_head, Some(&json!([{ "id": A }])));
        assert_eq!(core.items().len(), 1);
        let first = core.start();
        let second = core.start();
        core.head(A, second, Some(&json!([{ "id": A, "name": "second" }])));
        core.head(A, first, Some(&json!([{ "id": A, "name": "first" }])));
        assert_eq!(core.items().len(), 2);
        assert!(core.items()[1].marks.contains("second"));
        let other = core.start();
        core.head(A, other, Some(&json!([{ "id": B }])));
        assert_eq!(core.items().len(), 2);
    }

    #[test]
    fn a_head_older_than_a_note_of_its_machine_repeats_the_note() {
        let mut core = Core::default();
        let head = core.start();
        core.stream(&json!({ "nodeId": A, "state": "disconnected" }));
        core.head(A, head, Some(&json!([{ "id": A, "reach": "online" }])));
        assert_eq!(kinds(&core), [
            ("stream".into(), A.into(), "disconnected".into()),
            ("head".into(), A.into(), "".into()),
            ("stream".into(), A.into(), "disconnected".into()),
        ]);
    }

    #[test]
    fn the_stream_follows_packages_ui() {
        let mut core = Core::default();
        assert_eq!(core.stream(&json!({ "nodeId": A, "state": "connected" })).heads, [A]);
        assert_eq!(core.stream(&json!({ "nodeId": A, "state": "connected", "wasReady": false })).heads, Vec::<String>::new());
        assert_eq!(core.stream(&json!({ "nodeId": A, "state": "disconnected" })).heads, Vec::<String>::new());
        assert_eq!(core.stream(&json!({ "nodeId": A, "state": "list" })).heads, [A]);
        assert_eq!(core.stream(&json!({ "nodeId": A, "state": "gap", "wasReady": true })).heads, [A]);
        assert_eq!(core.stream(&json!({ "nodeId": "not-a-node", "state": "connected" })), Next::default());
        assert_eq!(core.stream(&json!({ "nodeId": A, "state": "other" })), Next::default());
        assert_eq!(kinds(&core).iter().map(|k| k.2.as_str()).collect::<Vec<_>>(), ["connected", "connected", "disconnected"]);
    }

    #[test]
    fn a_clipped_machine_gets_its_head_read() {
        let mut core = Core::default();
        let t = core.start();
        let next = core.global(t, Some(&json!([{ "id": A, "clipped": true }, { "id": B }])));
        assert_eq!(next.heads, [A]);
    }

    #[test]
    fn the_ring_keeps_the_last_updates_and_the_sequence_keeps_growing() {
        let mut core = Core::default();
        for _ in 0..RING + 5 {
            core.stream(&json!({ "nodeId": A, "state": "disconnected" }));
        }
        let items = core.items();
        assert_eq!(items.len(), RING);
        assert_eq!(items[0].seq, 6.0);
        assert_eq!(items.last().unwrap().seq, (RING + 5) as f64);
    }
}
