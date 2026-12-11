//! Streamed GETs to the connected OpenChamber server for the JS host's
//! `fetch` of `text/event-stream` routes (and so its `EventSource`): the
//! bridge's `Routes.request` reads a whole body, which an event stream never
//! ends. A thread of its own reads the body through the kit's cancellable
//! `forward_stream` (patches/opencode-kit/0002) into a bounded queue; JS takes
//! the steps with `read`.
//!
//! The queue holds `QUEUE` steps. When it is full the reader waits, so the
//! upstream read pauses with it and memory stays bounded. nsh-core 0.9.0 tells
//! a module nothing when the JS engine that opened a stream goes away, so a
//! stream is owned by its reads: one that no read has waited on for
//! `ABANDONED_AFTER` is closed by its own thread at its next step (a server
//! heartbeat at the latest), and the process's end takes the rest.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use opencode_kit::client::{PreviewAbort, Server};
use tokio::sync::mpsc;
use tokio::sync::mpsc::error::TrySendError;

use super::RouteStreamEvent;

const READ_BATCH: usize = 64;
const QUEUE: usize = 16;
const FULL_QUEUE_WAIT: Duration = Duration::from_millis(20);

/// The longest wait for the next byte of a stream: over twice the longest
/// heartbeat the server sends (30 s), so a quiet but healthy stream lives on
/// and the app's own silence limit decides first.
pub(crate) const STREAM_IDLE: Duration = Duration::from_secs(75);

/// How long a stream may go without a read waiting on it before its thread
/// closes it: three of the server's longest heartbeats.
const ABANDONED_AFTER: Duration = Duration::from_secs(90);

type Steps = Arc<tokio::sync::Mutex<mpsc::Receiver<RouteStreamEvent>>>;

struct Reads {
    waiting: usize,
    last: Instant,
}

impl Reads {
    fn abandoned(&self) -> bool {
        self.waiting == 0 && self.last.elapsed() > ABANDONED_AFTER
    }
}

type SharedReads = Arc<Mutex<Reads>>;

struct OpenStream {
    abort: PreviewAbort,
    steps: Steps,
    reads: SharedReads,
}

fn open_streams() -> &'static Mutex<HashMap<u32, OpenStream>> {
    static STREAMS: OnceLock<Mutex<HashMap<u32, OpenStream>>> = OnceLock::new();
    STREAMS.get_or_init(Default::default)
}

static NEXT_STREAM: AtomicU32 = AtomicU32::new(1);

fn forget(id: u32) -> Option<OpenStream> {
    open_streams().lock().ok().and_then(|mut streams| streams.remove(&id))
}

fn abandoned(reads: &SharedReads) -> bool {
    reads.lock().map_or(true, |reads| reads.abandoned())
}

/// Queues `step`, waiting while the queue is full. False when the stream was
/// closed, aborted or abandoned meanwhile.
fn deliver(send: &mpsc::Sender<RouteStreamEvent>, reads: &SharedReads, abort: &PreviewAbort, mut step: RouteStreamEvent) -> bool {
    loop {
        if abort.is_aborted() || abandoned(reads) {
            return false;
        }
        match send.try_send(step) {
            Ok(()) => return true,
            Err(TrySendError::Full(back)) => {
                step = back;
                std::thread::sleep(FULL_QUEUE_WAIT);
            }
            Err(TrySendError::Closed(_)) => return false,
        }
    }
}

/// Starts reading `path` with `headers` on a thread of its own. Returns the
/// stream's id.
pub(super) fn open(server: Server, path: String, headers: Vec<(String, String)>) -> Result<u32, String> {
    let id = NEXT_STREAM.fetch_add(1, Ordering::Relaxed);
    let abort = PreviewAbort::new();
    let reads: SharedReads = Arc::new(Mutex::new(Reads { waiting: 0, last: Instant::now() }));
    let (send, receive) = mpsc::channel(QUEUE);
    open_streams()
        .lock()
        .map_err(|_| "the stream registry is unusable".to_owned())?
        .insert(id, OpenStream { abort: abort.clone(), steps: Arc::new(tokio::sync::Mutex::new(receive)), reads: reads.clone() });
    let reader = std::thread::Builder::new().name("openchamber-route-stream".into()).spawn(move || {
        let headers: Vec<(&str, &str)> = headers.iter().map(|(name, value)| (name.as_str(), value.as_str())).collect();
        let queue = |step| deliver(&send, &reads, &abort, step);
        let mut answered = false;
        let clean = server.forward_stream(
            &path,
            &headers,
            STREAM_IDLE,
            &abort,
            |head| {
                answered = true;
                queue(RouteStreamEvent::open(head.status, head.content_type.clone())) && head.status == 200
            },
            |bytes| queue(RouteStreamEvent::bytes(bytes)),
        );
        if abort.is_aborted() {
            return;
        }
        if abandoned(&reads) {
            forget(id);
            return;
        }
        let last = match (answered, clean) {
            (true, true) => RouteStreamEvent::new("end"),
            (true, false) => RouteStreamEvent::error("The OpenChamber server's stream broke off or went silent"),
            (false, _) => RouteStreamEvent::error("Could not reach the OpenChamber server"),
        };
        if !queue(last) {
            forget(id);
        }
    });
    if let Err(error) = reader {
        forget(id);
        return Err(error.to_string());
    }
    Ok(id)
}

struct Waiting(SharedReads);

impl Waiting {
    fn start(reads: SharedReads) -> Self {
        if let Ok(mut state) = reads.lock() {
            state.waiting += 1;
            state.last = Instant::now();
        }
        Self(reads)
    }
}

impl Drop for Waiting {
    fn drop(&mut self) {
        if let Ok(mut state) = self.0.lock() {
            state.waiting = state.waiting.saturating_sub(1);
            state.last = Instant::now();
        }
    }
}

/// The steps queued since the last read, waiting for at least one; none once
/// the stream is over, closed or abandoned.
pub(super) async fn read(id: u32) -> Vec<RouteStreamEvent> {
    let stream = open_streams().lock().ok().and_then(|streams| streams.get(&id).map(|stream| (stream.steps.clone(), stream.reads.clone())));
    let Some((steps, reads)) = stream else {
        return Vec::new();
    };
    let _waiting = Waiting::start(reads);
    let mut steps = steps.lock().await;
    let Some(first) = steps.recv().await else {
        forget(id);
        return Vec::new();
    };
    let mut batch = vec![first];
    while batch.len() < READ_BATCH {
        match steps.try_recv() {
            Ok(step) => batch.push(step),
            Err(_) => break,
        }
    }
    if batch.last().is_some_and(|step| step.kind == "end" || step.kind == "error") {
        forget(id);
    }
    batch
}

/// Stops the stream `id`; reads of it return nothing more.
pub(super) fn close(id: u32) {
    if let Some(stream) = forget(id) {
        stream.abort.abort();
    }
}
