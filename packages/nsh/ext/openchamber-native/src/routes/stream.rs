//! Streamed GETs to the connected OpenChamber server for the JS host's
//! `fetch` of `text/event-stream` routes (and so its `EventSource`): the
//! bridge's `Routes.request` reads a whole body, which an event stream never
//! ends. A thread of its own reads the body through the kit's cancellable
//! `forward_stream` (patches/opencode-kit/0002) and queues its steps; JS
//! takes them with `read`.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use opencode_kit::client::{PreviewAbort, Server};
use tokio::sync::mpsc;

use super::RouteStreamEvent;

const READ_BATCH: usize = 64;

/// The longest wait for the next byte of a stream: over twice the longest
/// heartbeat the server sends (30 s), so a quiet but healthy stream lives on
/// and the app's own silence limit decides first.
pub(crate) const STREAM_IDLE: Duration = Duration::from_secs(75);

type Steps = Arc<tokio::sync::Mutex<mpsc::UnboundedReceiver<RouteStreamEvent>>>;

struct OpenStream {
    abort: PreviewAbort,
    steps: Steps,
}

fn open_streams() -> &'static Mutex<HashMap<u32, OpenStream>> {
    static STREAMS: OnceLock<Mutex<HashMap<u32, OpenStream>>> = OnceLock::new();
    STREAMS.get_or_init(Default::default)
}

static NEXT_STREAM: AtomicU32 = AtomicU32::new(1);

fn forget(id: u32) -> Option<OpenStream> {
    open_streams().lock().ok().and_then(|mut streams| streams.remove(&id))
}

/// Starts reading `path` with `headers` on a thread of its own. Returns the
/// stream's id.
pub(super) fn open(server: Server, path: String, headers: Vec<(String, String)>) -> Result<u32, String> {
    let id = NEXT_STREAM.fetch_add(1, Ordering::Relaxed);
    let abort = PreviewAbort::new();
    let (send, receive) = mpsc::unbounded_channel();
    open_streams()
        .lock()
        .map_err(|_| "the stream registry is unusable".to_owned())?
        .insert(id, OpenStream { abort: abort.clone(), steps: Arc::new(tokio::sync::Mutex::new(receive)) });
    let reader = std::thread::Builder::new().name("openchamber-route-stream".into()).spawn(move || {
        let mut answered = false;
        let headers: Vec<(&str, &str)> = headers.iter().map(|(name, value)| (name.as_str(), value.as_str())).collect();
        let clean = server.forward_stream(
            &path,
            &headers,
            STREAM_IDLE,
            &abort,
            |head| {
                answered = true;
                let _ = send.send(RouteStreamEvent::open(head.status, head.content_type.clone()));
                head.status == 200
            },
            |bytes| send.send(RouteStreamEvent::bytes(bytes)).is_ok(),
        );
        if abort.is_aborted() {
            return;
        }
        let last = match (answered, clean) {
            (true, true) => RouteStreamEvent::new("end"),
            (true, false) => RouteStreamEvent::error("The OpenChamber server's stream broke off or went silent"),
            (false, _) => RouteStreamEvent::error("Could not reach the OpenChamber server"),
        };
        let _ = send.send(last);
    });
    if let Err(error) = reader {
        forget(id);
        return Err(error.to_string());
    }
    Ok(id)
}

/// The steps queued since the last read, waiting for at least one; none once
/// the stream is over or closed.
pub(super) async fn read(id: u32) -> Vec<RouteStreamEvent> {
    let steps = open_streams().lock().ok().and_then(|streams| streams.get(&id).map(|stream| stream.steps.clone()));
    let Some(steps) = steps else {
        return Vec::new();
    };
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
