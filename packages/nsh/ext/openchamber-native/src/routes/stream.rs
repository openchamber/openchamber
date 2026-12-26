//! Streamed GETs to the connected OpenChamber server for the JS host's
//! `fetch` of `text/event-stream` routes (and so its `EventSource`): the
//! bridge's `Routes.request` reads a whole body, which an event stream never
//! ends. A thread of its own reads the body through the kit's cancellable
//! `forward_stream` (patches/opencode-kit/0002) into a bounded queue; JS takes
//! the steps with `read`.
//!
//! The queue holds `QUEUE` steps. When it is full the reader waits, so the
//! upstream read pauses with it and memory stays bounded. A window that closes
//! takes its streams with it (`close_window`). When the JS engine of the first
//! one goes away, nsh-core 0.9.0 tells a module nothing, so a stream is also
//! owned by its reads: one that no read has waited on for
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
        self.abandoned_at(Instant::now())
    }

    fn abandoned_at(&self, now: Instant) -> bool {
        self.waiting == 0 && now.saturating_duration_since(self.last) > ABANDONED_AFTER
    }
}

type SharedReads = Arc<Mutex<Reads>>;

struct OpenStream {
    abort: PreviewAbort,
    steps: Steps,
    reads: SharedReads,
    window: u32,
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

/// Queues `step`, calling `wait` between tries while the queue is full. False
/// when the stream was closed, aborted or abandoned meanwhile.
fn deliver(send: &mpsc::Sender<RouteStreamEvent>, reads: &SharedReads, abort: &PreviewAbort, mut step: RouteStreamEvent, mut wait: impl FnMut()) -> bool {
    loop {
        if abort.is_aborted() || abandoned(reads) {
            return false;
        }
        match send.try_send(step) {
            Ok(()) => return true,
            Err(TrySendError::Full(back)) => {
                step = back;
                wait();
            }
            Err(TrySendError::Closed(_)) => return false,
        }
    }
}

/// Starts reading `path` with `headers` on a thread of its own. Returns the
/// stream's id.
pub(super) fn open(server: Server, path: String, headers: Vec<(String, String)>) -> Result<u32, String> {
    start(server, path, headers).map(|(id, _reader)| id)
}

/// `open`, also handing back the reading thread, which `open` lets run on
/// its own.
fn start(server: Server, path: String, headers: Vec<(String, String)>) -> Result<(u32, std::thread::JoinHandle<()>), String> {
    let id = NEXT_STREAM.fetch_add(1, Ordering::Relaxed);
    let abort = PreviewAbort::new();
    let reads: SharedReads = Arc::new(Mutex::new(Reads { waiting: 0, last: Instant::now() }));
    let (send, receive) = mpsc::channel(QUEUE);
    open_streams()
        .lock()
        .map_err(|_| "the stream registry is unusable".to_owned())?
        .insert(id, OpenStream { abort: abort.clone(), steps: Arc::new(tokio::sync::Mutex::new(receive)), reads: reads.clone(), window: crate::app_window::id() });
    let reader = std::thread::Builder::new().name("openchamber-route-stream".into()).spawn(move || {
        let headers: Vec<(&str, &str)> = headers.iter().map(|(name, value)| (name.as_str(), value.as_str())).collect();
        let queue = |step| deliver(&send, &reads, &abort, step, || std::thread::sleep(FULL_QUEUE_WAIT));
        let mut answered = false;
        let clean = server.forward_stream(
            &path,
            &headers,
            STREAM_IDLE,
            &abort,
            |head| {
                answered = true;
                queue(RouteStreamEvent::open(head.status, head.content_type.clone(), head.content_length)) && head.status == 200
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
    match reader {
        Ok(reader) => Ok((id, reader)),
        Err(error) => {
            forget(id);
            Err(error.to_string())
        }
    }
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

/// Stops the streams the code of `window` opened: it is gone and cannot.
pub(super) fn close_window(window: u32) {
    let Ok(mut streams) = open_streams().lock() else { return };
    for (_, stream) in streams.extract_if(|_, stream| stream.window == window) {
        stream.abort.abort();
    }
}

/// Stops every open stream, when the app leaves their server.
pub(crate) fn close_all() {
    let open: Vec<OpenStream> = open_streams().lock().map(|mut streams| streams.drain().map(|(_, stream)| stream).collect()).unwrap_or_default();
    for stream in open {
        stream.abort.abort();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::task::{Context, Poll, Wake, Waker};

    const EVENT_STREAM_HEAD: &[u8] = b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n";

    struct Unpark(std::thread::Thread);

    impl Wake for Unpark {
        fn wake(self: Arc<Self>) {
            self.0.unpark();
        }
    }

    /// Runs `read`'s future on this thread; tokio's channel and mutex wake it.
    fn block_on<F: std::future::Future>(future: F) -> F::Output {
        let waker = Waker::from(Arc::new(Unpark(std::thread::current())));
        let mut context = Context::from_waker(&waker);
        let mut future = std::pin::pin!(future);
        loop {
            if let Poll::Ready(output) = future.as_mut().poll(&mut context) {
                return output;
            }
            std::thread::park();
        }
    }

    fn listen() -> (TcpListener, String) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let hub = format!("http://{}", listener.local_addr().unwrap());
        (listener, hub)
    }

    /// Accepts one request: the open connection, and its request line and
    /// headers in lower case.
    fn accept(listener: &TcpListener) -> (TcpStream, Vec<String>) {
        let (stream, _) = listener.accept().unwrap();
        stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        let mut reader = BufReader::new(stream.try_clone().unwrap());
        let mut lines = Vec::new();
        loop {
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            if line == "\r\n" || line.is_empty() {
                return (stream, lines);
            }
            lines.push(line.trim_end().to_ascii_lowercase());
        }
    }

    /// Whether the client closed the connection; false when it is still open
    /// after the 5 s read timeout.
    fn closed_by_client(mut stream: TcpStream) -> bool {
        let mut byte = [0u8; 1];
        match stream.read(&mut byte) {
            Ok(read) => read == 0,
            Err(error) => !matches!(error.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut),
        }
    }

    fn registered(id: u32) -> bool {
        open_streams().lock().unwrap().contains_key(&id)
    }

    fn finished(batch: &[RouteStreamEvent]) -> bool {
        batch.is_empty() || batch.last().is_some_and(|step| step.kind == "end" || step.kind == "error")
    }

    fn read_to_the_end(id: u32) -> Vec<RouteStreamEvent> {
        let mut steps = Vec::new();
        loop {
            let batch = block_on(read(id));
            let done = finished(&batch);
            steps.extend(batch);
            if done {
                return steps;
            }
        }
    }

    fn kinds(steps: &[RouteStreamEvent]) -> Vec<&str> {
        steps.iter().map(|step| step.kind.as_str()).collect()
    }

    fn long_ago() -> Instant {
        Instant::now().checked_sub(ABANDONED_AFTER + Duration::from_secs(1)).expect("the monotonic clock started over 91 s ago")
    }

    fn reads(last: Instant, waiting: usize) -> SharedReads {
        Arc::new(Mutex::new(Reads { waiting, last }))
    }

    #[test]
    fn delivers_the_head_then_the_body_in_order_then_the_end() {
        let (listener, hub) = listen();
        let server = std::thread::spawn(move || {
            let (mut stream, request) = accept(&listener);
            stream.write_all(EVENT_STREAM_HEAD).unwrap();
            stream.write_all(b"data: one\n\n").unwrap();
            stream.flush().unwrap();
            stream.write_all(b"data: two\n\n").unwrap();
            request
        });
        let headers = vec![
            ("last-event-id".to_owned(), "7".to_owned()),
            ("x-opencode-directory".to_owned(), "/repo".to_owned()),
            ("authorization".to_owned(), "Bearer from-js".to_owned()),
        ];
        let (id, reader) = start(Server::anonymous(&hub), "/api/openchamber/events?heartbeat=25000".to_owned(), headers).unwrap();
        let steps = read_to_the_end(id);
        reader.join().unwrap();
        let request = server.join().unwrap();

        assert_eq!(request[0], "get /api/openchamber/events?heartbeat=25000 http/1.1");
        assert!(request.contains(&"last-event-id: 7".to_owned()));
        assert!(request.contains(&"x-opencode-directory: /repo".to_owned()));
        assert!(!request.iter().any(|line| line.starts_with("authorization:")));
        let kinds = kinds(&steps);
        assert_eq!(kinds.first(), Some(&"open"));
        assert_eq!(kinds.last(), Some(&"end"));
        assert!(kinds[1..kinds.len() - 1].iter().all(|kind| *kind == "bytes"));
        assert_eq!(steps[0].status, Some(200));
        assert_eq!(steps[0].content_type.as_deref(), Some("text/event-stream"));
        let body: Vec<u8> = steps.iter().filter_map(|step| step.bytes.clone()).flatten().collect();
        assert_eq!(body, b"data: one\n\ndata: two\n\n");
        assert!(!registered(id));
    }

    #[test]
    fn a_refused_or_unreachable_stream_ends_in_an_error() {
        let (listener, hub) = listen();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = accept(&listener);
            stream.write_all(b"HTTP/1.1 503 Service Unavailable\r\nContent-Type: text/plain\r\nContent-Length: 4\r\nConnection: close\r\n\r\nbusy").unwrap();
        });
        let (id, reader) = start(Server::anonymous(&hub), "/api/openchamber/events".to_owned(), Vec::new()).unwrap();
        let steps = read_to_the_end(id);
        reader.join().unwrap();
        server.join().unwrap();
        assert_eq!(kinds(&steps), ["open", "error"]);
        assert_eq!(steps[0].status, Some(503));
        assert_eq!(steps[0].content_type.as_deref(), Some("text/plain"));
        assert!(!registered(id));

        let (gone, hub) = listen();
        drop(gone);
        let (id, reader) = start(Server::anonymous(&hub), "/api/openchamber/events".to_owned(), Vec::new()).unwrap();
        let steps = read_to_the_end(id);
        reader.join().unwrap();
        assert_eq!(kinds(&steps), ["error"]);
        assert_eq!(steps[0].message.as_deref(), Some("Could not reach the OpenChamber server"));
        assert!(!registered(id));
    }

    #[cfg(feature = "desktop-sidecar-bearer")]
    #[test]
    fn a_forwarded_event_stream_uses_the_ready_sidecar_bearer() {
        let (listener, hub) = listen();
        let token = format!("oc_client_desktop_{}", "x".repeat(43));
        let expected = format!("authorization: bearer {token}");
        let sidecar = Server::from_loopback_bearer(&hub, &token, || true).unwrap();
        let server = std::thread::spawn(move || {
            let (mut stream, request) = accept(&listener);
            stream.write_all(EVENT_STREAM_HEAD).unwrap();
            request
        });
        let (id, reader) = start(sidecar, "/api/openchamber/events".to_owned(), Vec::new()).unwrap();
        let steps = read_to_the_end(id);
        reader.join().unwrap();
        assert_eq!(kinds(&steps), ["open", "end"]);
        assert!(server.join().unwrap().contains(&expected));
    }

    #[test]
    fn closing_from_js_aborts_the_upstream_and_forgets_the_stream() {
        let (listener, hub) = listen();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = accept(&listener);
            stream.write_all(EVENT_STREAM_HEAD).unwrap();
            stream.write_all(b"data: one\n\n").unwrap();
            stream.flush().unwrap();
            closed_by_client(stream)
        });
        let (id, reader) = start(Server::anonymous(&hub), "/api/openchamber/events".to_owned(), Vec::new()).unwrap();
        let mut steps = Vec::new();
        while !steps.iter().any(|step: &RouteStreamEvent| step.kind == "bytes") {
            let batch = block_on(read(id));
            assert!(!finished(&batch), "the stream ended before its first bytes: {:?}", kinds(&batch));
            steps.extend(batch);
        }
        close(id);
        assert!(!registered(id));
        reader.join().unwrap();
        assert!(server.join().unwrap(), "the upstream connection stayed open after close");
        assert!(block_on(read(id)).is_empty());
    }

    #[test]
    fn a_window_that_closes_takes_its_own_streams_with_it() {
        let open_in = |window: u32| {
            let (listener, hub) = listen();
            let (id, reader) = crate::app_window::run_for(window, || start(Server::anonymous(&hub), "/api/openchamber/events".to_owned(), Vec::new())).unwrap();
            let (mut stream, _) = accept(&listener);
            stream.write_all(EVENT_STREAM_HEAD).unwrap();
            stream.flush().unwrap();
            assert_eq!(kinds(&block_on(read(id))), ["open"]);
            (id, reader, stream)
        };
        let (closed, closed_reader, closed_upstream) = open_in(9101);
        let (kept, kept_reader, kept_upstream) = open_in(9102);

        close_window(9101);
        closed_reader.join().unwrap();
        assert!(closed_by_client(closed_upstream), "the closed window's connection stayed open");
        assert!(!registered(closed));
        assert!(registered(kept));

        close(kept);
        kept_reader.join().unwrap();
        drop(kept_upstream);
    }

    #[test]
    fn a_stream_no_read_waits_on_is_reaped_at_its_next_step() {
        let (listener, hub) = listen();
        let (heartbeat, wait_for_heartbeat) = std::sync::mpsc::channel::<()>();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = accept(&listener);
            stream.write_all(EVENT_STREAM_HEAD).unwrap();
            stream.flush().unwrap();
            wait_for_heartbeat.recv().unwrap();
            stream.write_all(b": heartbeat\n\n").unwrap();
            stream.flush().unwrap();
            closed_by_client(stream)
        });
        let (id, reader) = start(Server::anonymous(&hub), "/api/openchamber/events".to_owned(), Vec::new()).unwrap();
        assert_eq!(kinds(&block_on(read(id))), ["open"]);
        open_streams().lock().unwrap().get(&id).unwrap().reads.lock().unwrap().last = long_ago();
        heartbeat.send(()).unwrap();
        reader.join().unwrap();
        assert!(!registered(id));
        assert!(server.join().unwrap(), "the upstream connection stayed open after the reaper closed the stream");
        assert!(block_on(read(id)).is_empty());
    }

    #[test]
    fn a_stream_is_abandoned_only_after_ninety_quiet_seconds_without_a_waiting_read() {
        let start = Instant::now();
        let quiet = Reads { waiting: 0, last: start };
        assert!(!quiet.abandoned_at(start));
        assert!(!quiet.abandoned_at(start + ABANDONED_AFTER));
        assert!(quiet.abandoned_at(start + ABANDONED_AFTER + Duration::from_millis(1)));
        let waited_on = Reads { waiting: 1, last: start };
        assert!(!waited_on.abandoned_at(start + ABANDONED_AFTER * 10));
    }

    fn full_queue() -> (mpsc::Sender<RouteStreamEvent>, mpsc::Receiver<RouteStreamEvent>) {
        let (send, receive) = mpsc::channel(1);
        send.try_send(RouteStreamEvent::new("first")).unwrap();
        (send, receive)
    }

    #[test]
    fn a_full_queue_waits_then_delivers_the_step_in_order_once_there_is_room() {
        let (send, mut receive) = full_queue();
        let mut waits = 0;
        let mut full_at_first_wait = false;
        let mut drained = Vec::new();
        let delivered = deliver(&send, &reads(Instant::now(), 0), &PreviewAbort::new(), RouteStreamEvent::new("second"), || {
            waits += 1;
            assert!(waits < 3, "deliver kept waiting after the queue had room");
            if waits == 1 {
                full_at_first_wait = send.capacity() == 0;
                drained.push(receive.try_recv().unwrap().kind);
            }
        });
        assert!(delivered);
        assert_eq!(waits, 1);
        assert!(full_at_first_wait);
        assert_eq!(drained, ["first"]);
        assert_eq!(receive.try_recv().map(|step| step.kind).ok(), Some("second".to_owned()));
        assert!(receive.try_recv().is_err());
    }

    #[test]
    fn a_full_queue_gives_up_when_the_stream_is_aborted_abandoned_or_closed_while_it_waits() {
        let (send, mut receive) = full_queue();
        let abort = PreviewAbort::new();
        let mut waits = 0;
        let delivered = deliver(&send, &reads(Instant::now(), 0), &abort, RouteStreamEvent::new("second"), || {
            waits += 1;
            assert!(waits < 3, "deliver kept waiting after the stream was aborted");
            assert_eq!(send.capacity(), 0);
            abort.abort();
        });
        assert!(!delivered);
        assert_eq!(waits, 1);
        assert_eq!(receive.try_recv().map(|step| step.kind).ok(), Some("first".to_owned()));
        assert!(receive.try_recv().is_err());

        let (send, mut receive) = full_queue();
        let quiet = reads(Instant::now(), 0);
        let mut waits = 0;
        let delivered = deliver(&send, &quiet, &PreviewAbort::new(), RouteStreamEvent::new("second"), || {
            waits += 1;
            assert!(waits < 3, "deliver kept waiting after the stream was abandoned");
            assert_eq!(send.capacity(), 0);
            quiet.lock().unwrap().last = long_ago();
        });
        assert!(!delivered);
        assert_eq!(waits, 1);
        assert_eq!(receive.try_recv().map(|step| step.kind).ok(), Some("first".to_owned()));
        assert!(receive.try_recv().is_err());

        let (send, receive) = full_queue();
        let mut receiver = Some(receive);
        let mut waits = 0;
        let delivered = deliver(&send, &reads(Instant::now(), 0), &PreviewAbort::new(), RouteStreamEvent::new("second"), || {
            waits += 1;
            assert!(waits < 3, "deliver kept waiting after the receiver was closed");
            assert_eq!(send.capacity(), 0);
            receiver.take();
        });
        assert!(!delivered);
        assert_eq!(waits, 1);
        assert!(send.is_closed());
    }
}
