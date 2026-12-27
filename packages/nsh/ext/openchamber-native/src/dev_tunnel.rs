//! Dev server tunnels for the browser panel (`desktop_dev_tunnel_*`), the
//! local end of `packages/web/server/lib/dev-tunnel`: a loopback listener on
//! this machine whose every connection is one WebSocket to the runtime's
//! `/api/dev-tunnel`, raw bytes both ways, nothing rewritten. The page then
//! loads `http://openchamber-preview.localhost:<port>/`.
//!
//! Direct runtimes dial the WebSocket here (a small RFC 6455 client over the
//! app's TLS roots, no new dependency), with the window's bearer and request
//! headers, never in the URL, and only after the server on that very connection
//! has given the id this window's server has ([`identified`]). Relay runtimes hand each connection to the
//! app's UI, which carries its bytes through the E2EE relay
//! (`relayDevTunnelListen` / `relayDevTunnelPost`), as Electron's
//! `relay-dev-tunnel.mjs` does. Listeners bind `127.0.0.1` only.

use std::{
    collections::{HashMap, VecDeque},
    io::{ErrorKind, Read, Write},
    net::{Shutdown, TcpListener, TcpStream, ToSocketAddrs},
    sync::{
        Arc, Mutex, OnceLock,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};

use nsh_core::prelude::*;
use serde_json::{Value, json};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(10);
const RELAY_READY_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_HEALTH_BYTES: usize = 64 * 1024;
const MAX_FRAME: u64 = 16 * 1024 * 1024;
/// How much of what browsers send may wait for the UI; past it their sockets are read later.
const RELAY_QUEUE_LIMIT: usize = 8 * 1024 * 1024;
/// How much of an answer may wait for a browser that reads slowly. The relay cannot be told to
/// slow down, so past it the connection ends.
const RELAY_ANSWER_LIMIT: usize = 256 * 1024 * 1024;
const GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

type Sockets = Arc<Mutex<HashMap<u64, TcpStream>>>;

struct Listener {
    local_port: u16,
    stop: Arc<AtomicBool>,
    window: String,
    /// Its open connections, shut down when the listener closes.
    sockets: Sockets,
}

/// A connection's place in its listener's [`Sockets`], given up when the
/// connection ends.
struct Registered {
    id: u64,
    sockets: Sockets,
}

impl Drop for Registered {
    fn drop(&mut self) {
        if let Ok(mut sockets) = self.sockets.lock() {
            sockets.remove(&self.id);
        }
    }
}

struct RelayConnection {
    socket: TcpStream,
    ready: Arc<AtomicBool>,
    window: String,
    /// Bytes for the browser, written by a thread of its own so the UI never
    /// waits on a browser that stopped reading.
    writer: std::sync::mpsc::Sender<Vec<u8>>,
    queued: Arc<std::sync::atomic::AtomicUsize>,
}

#[derive(Default)]
struct Tunnels {
    listeners: HashMap<String, Listener>,
    relay: HashMap<String, RelayConnection>,
    events: VecDeque<RelayEvent>,
    queued_bytes: usize,
}

fn tunnels() -> &'static Mutex<Tunnels> {
    static TUNNELS: OnceLock<Mutex<Tunnels>> = OnceLock::new();
    TUNNELS.get_or_init(Mutex::default)
}

fn relay_notify() -> &'static tokio::sync::Notify {
    static NOTIFY: OnceLock<tokio::sync::Notify> = OnceLock::new();
    NOTIFY.get_or_init(tokio::sync::Notify::new)
}

/// A relay connection's event for the window's UI (Electron's
/// `RelayDevTunnelEvent`): `connect`, `data` with its bytes, or `close`.
#[derive(Clone, Debug, JsObject)]
pub struct RelayEvent {
    pub window: String,
    pub connection_id: String,
    pub remote_port: u32,
    pub upstream: String,
    pub kind: String,
    pub data: Vec<u8>,
}

/// The dev server tunnels.
#[module]
pub struct DevTunnel;

#[module]
impl DevTunnel {
    /// Opens (or reuses) the listener for dev server `port` of the runtime
    /// at `base_url` (`upstream`: `host`, `space:<id>`, `node:<id>`), whose
    /// connections dial `/api/dev-tunnel` with `headers` (JSON object).
    /// JSON `{ localPort, reused }`.
    pub fn open(base_url: String, port: u32, upstream: String, headers: String) -> Result<String, String> {
        let port = checked_port(port)?;
        let directory = upstream_directory(&upstream)?;
        let target = websocket_target(&base_url, port, directory.as_deref())?;
        let headers = checked_headers(&headers)?;
        // The window's own server brings its credentials itself; TSX does not hold them.
        let hub = crate::sync::hub();
        if hub.as_ref().is_some_and(|hub| hub.base != base_url.trim().trim_end_matches('/')) {
            return Err(crate::sync::switch::MOVED.into());
        }
        let key = format!("{}{}|{upstream}|{port}", direct_key(crate::sync::switch::connection_number()), base_url.trim());
        if let Some(existing) = tunnels().lock().map_err(|_| "tunnels: lock poisoned")?.listeners.get(&key) {
            return Ok(json!({ "localPort": existing.local_port, "reused": true }).to_string());
        }
        let server_id = crate::sync::switch::server_id();
        let local_port = listen(&key, String::new(), move |socket, registered| {
            let (target, mut headers, mut server_id) = (target.clone(), headers.clone(), server_id.clone());
            if let Some(hub) = &hub {
                let Ok(own) = own_headers(hub, &headers) else { return };
                headers.extend(own);
                #[cfg(not(target_arch = "wasm32"))]
                if let Some(now) = hub.expected_id() { server_id = now }
            }
            std::thread::spawn(move || {
                let _ = pipe(socket, &target, &headers, &server_id);
                drop(registered);
            });
        })?;
        Ok(json!({ "localPort": local_port, "reused": false }).to_string())
    }

    /// Closes the direct listener for that runtime, port and upstream.
    pub fn close(base_url: String, port: u32, upstream: String) -> Option<u32> {
        let key = format!("{}{}|{upstream}|{port}", direct_key(crate::sync::switch::connection_number()), base_url.trim());
        close_listener(&key).map(u32::from)
    }

    /// Opens (or reuses) a relay listener of window `window` for the relay
    /// target `target_key`; its connections go to that window's UI.
    pub fn open_relay(window: String, target_key: String, port: u32, upstream: String) -> Result<String, String> {
        let port = checked_port(port)?;
        upstream_directory(&upstream)?;
        if target_key.trim().is_empty() {
            return Err("A relay target key is required".into());
        }
        let key = format!("relay|{window}|{}|{upstream}|{port}", target_key.trim());
        if let Some(existing) = tunnels().lock().map_err(|_| "tunnels: lock poisoned")?.listeners.get(&key) {
            return Ok(json!({ "localPort": existing.local_port, "reused": true }).to_string());
        }
        let owner = window.clone();
        let local_port =
            listen(&key, window, move |socket, registered| relay_accept(socket, registered, &owner, port, &upstream))?;
        Ok(json!({ "localPort": local_port, "reused": false }).to_string())
    }

    /// Closes every relay listener window `window` opened; their local
    /// ports, as a JSON array.
    pub fn close_relay_for_window(window: String) -> String {
        let keys: Vec<String> = tunnels()
            .lock()
            .map(|t| {
                t.listeners
                    .iter()
                    .filter(|(k, l)| k.starts_with("relay|") && l.window == window)
                    .map(|(k, _)| k.clone())
                    .collect()
            })
            .unwrap_or_default();
        let ports: Vec<u16> = keys.iter().filter_map(|key| close_listener(key)).collect();
        if let Ok(mut t) = tunnels().lock() {
            t.events.retain(|event| event.window != window);
            t.queued_bytes = t.events.iter().map(|event| event.data.len()).sum();
        }
        json!(ports).to_string()
    }

    /// The next relay event for the UI.
    pub async fn next_relay_event(window: String) -> RelayEvent {
        loop {
            let mut notified = std::pin::pin!(relay_notify().notified());
            notified.as_mut().enable();
            if let Some(event) = tunnels().lock().ok().and_then(|mut t| {
                let event = t.events.iter().position(|event| event.window == window).and_then(|at| t.events.remove(at))?;
                t.queued_bytes = t.queued_bytes.saturating_sub(event.data.len());
                Some(event)
            }) {
                return event;
            }
            notified.await;
        }
    }

    /// The UI's message for relay connection `connection_id`: `ready` (its
    /// relay socket is open), `data` with bytes, or `close`.
    pub fn relay_post(window: String, connection_id: String, kind: String, data: Vec<u8>) {
        let found = tunnels().lock().ok().and_then(|tunnels| {
            let connection = tunnels.relay.get(&connection_id).filter(|c| c.window == window)?;
            Some((
                connection.socket.try_clone().ok()?,
                connection.ready.clone(),
                connection.writer.clone(),
                connection.queued.clone(),
            ))
        });
        let Some((socket, ready, writer, queued)) = found else { return };
        match kind.as_str() {
            "ready" => ready.store(true, Ordering::Release),
            "data" => {
                let len = data.len();
                if queued.fetch_add(len, Ordering::AcqRel) + len > RELAY_ANSWER_LIMIT || writer.send(data).is_err() {
                    let _ = socket.shutdown(Shutdown::Both);
                }
            }
            // The writer shuts the socket down once the bytes that came before are out.
            "close" => {
                if let Ok(mut tunnels) = tunnels().lock() {
                    tunnels.relay.remove(&connection_id);
                }
            }
            _ => {}
        }
    }
}

/// The credentials of `hub` that `given` does not name, or an error once the way to it is closed.
fn own_headers(hub: &opencode_kit::client::Server, given: &[(String, String)]) -> Result<Vec<(String, String)>, &'static str> {
    let auth = hub.auth_header_for_url(&format!("{}/api/dev-tunnel", hub.base))?;
    Ok(auth.map(|auth| ("Authorization".to_owned(), auth.to_owned())).into_iter().chain(hub.request_headers().iter().cloned())
        .filter(|(name, _)| !given.iter().any(|(taken, _)| taken.eq_ignore_ascii_case(name))).collect())
}

fn checked_port(port: u32) -> Result<u16, String> {
    u16::try_from(port).ok().filter(|port| *port > 0).ok_or_else(|| "A valid port is required".into())
}

/// `upstream`'s root on the runtime (Electron's `upstreamDirectoryOf`).
fn upstream_directory(upstream: &str) -> Result<Option<String>, String> {
    if upstream == "host" {
        return Ok(None);
    }
    let (kind, id) = upstream.split_once(':').ok_or("A valid upstream key is required")?;
    let valid = id.len() == 12 && id.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
    match kind {
        "space" if valid => Ok(Some(format!("/spaces/{id}"))),
        "node" if valid => Ok(Some(format!("/nodes/{id}"))),
        _ => Err("A valid upstream key is required".into()),
    }
}

struct Target {
    tls: bool,
    host: String,
    port: u16,
    path: String,
    /// Where the server says who it is.
    health: String,
}

impl Clone for Target {
    fn clone(&self) -> Self {
        Target { tls: self.tls, host: self.host.clone(), port: self.port, path: self.path.clone(), health: self.health.clone() }
    }
}

fn websocket_target(base_url: &str, port: u16, directory: Option<&str>) -> Result<Target, String> {
    let base = base_url.trim();
    let (tls, rest) = if let Some(rest) = base.strip_prefix("https://") {
        (true, rest)
    } else if let Some(rest) = base.strip_prefix("http://") {
        (false, rest)
    } else {
        return Err("The remote base URL must be http(s)".into());
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    if authority.is_empty() || authority.contains('@') {
        return Err("The remote base URL has no usable host".into());
    }
    let (host, explicit) = if let Some(inner) = authority.strip_prefix('[') {
        let (host, after) = inner.split_once(']').ok_or("The remote base URL has no usable host")?;
        (host.to_owned(), after.strip_prefix(':'))
    } else {
        match authority.rsplit_once(':') {
            Some((host, port)) => (host.to_owned(), Some(port)),
            None => (authority.to_owned(), None),
        }
    };
    let remote_port = match explicit {
        Some(port) => port.parse::<u16>().map_err(|_| "The remote base URL has an invalid port")?,
        None if tls => 443,
        None => 80,
    };
    // A server may be behind a proxy that serves it under a path.
    let prefix = rest[authority.len()..].split(['?', '#']).next().unwrap_or_default().trim_end_matches('/');
    let mut path = format!("{prefix}/api/dev-tunnel?port={port}");
    if let Some(directory) = directory {
        path.push_str("&directory=");
        path.push_str(&directory.replace('/', "%2F"));
    }
    Ok(Target { tls, host, port: remote_port, path, health: format!("{prefix}/health") })
}

fn checked_headers(raw: &str) -> Result<Vec<(String, String)>, String> {
    let value: Value = serde_json::from_str(raw).map_err(|_| "Invalid request headers")?;
    let Some(object) = value.as_object() else { return Ok(Vec::new()) };
    let mut headers = Vec::new();
    for (name, value) in object {
        let Some(value) = value.as_str().filter(|v| !v.is_empty()) else { continue };
        let name_ok =
            !name.is_empty() && name.bytes().all(|b| b.is_ascii_alphanumeric() || b"!#$%&'*+-.^_`|~".contains(&b));
        let value_ok = value.bytes().all(|b| b == b'\t' || (0x20..0x7f).contains(&b));
        let reserved =
            ["host", "upgrade", "connection", "sec-websocket-key", "sec-websocket-version", "origin", "content-length"]
                .contains(&name.to_ascii_lowercase().as_str());
        if !name_ok || !value_ok || reserved {
            return Err("Invalid request headers".into());
        }
        headers.push((name.clone(), value.to_owned()));
    }
    Ok(headers)
}

fn listen(key: &str, window: String, accept: impl Fn(TcpStream, Registered) + Send + 'static) -> Result<u16, String> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|_| "Failed to bind a local tunnel port")?;
    let local_port = listener.local_addr().map_err(|e| e.to_string())?.port();
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let stop = Arc::new(AtomicBool::new(false));
    let sockets: Sockets = Arc::default();
    tunnels()
        .lock()
        .map_err(|_| "tunnels: lock poisoned")?
        .listeners
        .insert(key.to_owned(), Listener { local_port, stop: stop.clone(), window, sockets: sockets.clone() });
    std::thread::spawn(move || {
        let mut next = 0u64;
        while !stop.load(Ordering::Acquire) {
            match listener.accept() {
                Ok((socket, _)) => {
                    let _ = socket.set_nonblocking(false);
                    let _ = socket.set_nodelay(true);
                    let Ok(clone) = socket.try_clone() else { continue };
                    next += 1;
                    let Ok(mut open) = sockets.lock() else { break };
                    if stop.load(Ordering::Acquire) {
                        let _ = clone.shutdown(Shutdown::Both);
                        break;
                    }
                    open.insert(next, clone);
                    drop(open);
                    accept(socket, Registered { id: next, sockets: sockets.clone() });
                }
                Err(error) if error.kind() == ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(25)),
                Err(_) => std::thread::sleep(Duration::from_millis(100)),
            }
        }
    });
    Ok(local_port)
}

fn close_listener(key: &str) -> Option<u16> {
    let listener = tunnels().lock().ok()?.listeners.remove(key)?;
    listener.stop.store(true, Ordering::Release);
    if let Ok(sockets) = listener.sockets.lock() {
        for socket in sockets.values() {
            let _ = socket.shutdown(Shutdown::Both);
        }
    }
    Some(listener.local_port)
}

/// Closes the listeners opened on connection `number` and their connections: they carry the
/// credentials of its server.
pub(crate) fn close_all(number: u64) {
    let keys: Vec<String> = tunnels().lock()
        .map(|tunnels| tunnels.listeners.keys().filter(|key| key.starts_with(&direct_key(number))).cloned().collect()).unwrap_or_default();
    for key in keys {
        close_listener(&key);
    }
}

fn direct_key(connection: u64) -> String {
    format!("direct|{connection}|")
}

fn relay_accept(socket: TcpStream, registered: Registered, window: &str, remote_port: u16, upstream: &str) {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let connection_id = format!("relay-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed));
    let ready = Arc::new(AtomicBool::new(false));
    let Ok(reader) = socket.try_clone() else { return };
    let event = |kind: &str, data: Vec<u8>| RelayEvent {
        window: window.to_owned(),
        connection_id: connection_id.clone(),
        remote_port: u32::from(remote_port),
        upstream: upstream.to_owned(),
        kind: kind.to_owned(),
        data,
    };
    let Ok(mut browser) = socket.try_clone() else { return };
    let (writer, chunks) = std::sync::mpsc::channel::<Vec<u8>>();
    let queued = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    {
        let queued = queued.clone();
        std::thread::spawn(move || {
            for chunk in chunks {
                let failed = browser.write_all(&chunk).is_err();
                queued.fetch_sub(chunk.len(), Ordering::AcqRel);
                if failed {
                    break;
                }
            }
            let _ = browser.shutdown(Shutdown::Both);
        });
    }
    if let Ok(mut tunnels) = tunnels().lock() {
        tunnels.relay.insert(
            connection_id.clone(),
            RelayConnection { socket, ready: ready.clone(), window: window.to_owned(), writer, queued },
        );
        tunnels.events.push_back(event("connect", Vec::new()));
    }
    relay_notify().notify_waiters();
    let closing = event("close", Vec::new());
    let data_event = move |data: Vec<u8>| RelayEvent { kind: "data".into(), data, ..closing.clone() };
    let close_event = event("close", Vec::new());
    std::thread::spawn(move || {
        let started = Instant::now();
        while !ready.load(Ordering::Acquire) {
            if started.elapsed() > RELAY_READY_TIMEOUT || !relay_open(&close_event.connection_id) {
                relay_closed(close_event);
                drop(registered);
                return;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        let mut reader = reader;
        let mut buffer = vec![0u8; 64 * 1024];
        loop {
            match reader.read(&mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(read) => {
                    if !relay_queue(&close_event.connection_id, data_event(buffer[..read].to_vec())) {
                        break;
                    }
                }
            }
        }
        relay_closed(close_event);
        drop(registered);
    });
}

/// Hands `event` to the UI, waiting while it has too much to take. False when the tunnels are gone.
fn relay_queue(connection_id: &str, event: RelayEvent) -> bool {
    loop {
        let Ok(mut tunnels) = tunnels().lock() else { return false };
        // The runtime closed it; the socket ends when its last bytes are out.
        if !tunnels.relay.contains_key(connection_id) {
            return true;
        }
        if tunnels.queued_bytes + event.data.len() <= RELAY_QUEUE_LIMIT {
            tunnels.queued_bytes += event.data.len();
            tunnels.events.push_back(event);
            drop(tunnels);
            relay_notify().notify_waiters();
            return true;
        }
        drop(tunnels);
        std::thread::sleep(Duration::from_millis(5));
    }
}

fn relay_open(connection_id: &str) -> bool {
    tunnels().lock().is_ok_and(|t| t.relay.contains_key(connection_id))
}

fn relay_closed(event: RelayEvent) {
    if let Ok(mut tunnels) = tunnels().lock()
        && let Some(connection) = tunnels.relay.remove(&event.connection_id)
    {
        let _ = connection.socket.shutdown(Shutdown::Both);
        tunnels.events.push_back(event);
    }
    relay_notify().notify_waiters();
}

/// A connection to the runtime while its first requests go one after another.
#[cfg(not(target_arch = "wasm32"))]
enum Stream {
    Plain(TcpStream),
    Tls(Box<rustls::StreamOwned<rustls::ClientConnection, TcpStream>>),
}

#[cfg(not(target_arch = "wasm32"))]
impl Read for Stream {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        match self {
            Stream::Plain(tcp) => tcp.read(buffer),
            Stream::Tls(tls) => tls.read(buffer),
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
impl Write for Stream {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        match self {
            Stream::Plain(tcp) => tcp.write(bytes),
            Stream::Tls(tls) => tls.write(bytes),
        }
    }

    fn flush(&mut self) -> std::io::Result<()> {
        match self {
            Stream::Plain(tcp) => tcp.flush(),
            Stream::Tls(tls) => tls.flush(),
        }
    }
}

/// The same connection once bytes go both ways: waiting for the runtime's bytes holds no lock, so
/// what the page sends leaves at once.
#[cfg(not(target_arch = "wasm32"))]
struct Wire {
    out: Mutex<TcpStream>,
    tls: Option<Mutex<rustls::ClientConnection>>,
}

#[cfg(not(target_arch = "wasm32"))]
impl Wire {
    /// The wire, the socket its bytes are read from, and what already came.
    fn of(stream: Stream) -> Result<(Self, TcpStream, Vec<u8>), String> {
        let (tcp, tls) = match stream {
            Stream::Plain(tcp) => (tcp, None),
            Stream::Tls(tls) => (tls.sock, Some(tls.conn)),
        };
        tcp.set_read_timeout(None).map_err(|e| e.to_string())?;
        let input = tcp.try_clone().map_err(|e| e.to_string())?;
        let wire = Wire { out: Mutex::new(tcp), tls: tls.map(Mutex::new) };
        let come = wire.opened(&[])?;
        Ok((wire, input, come))
    }

    fn send(&self, mut bytes: &[u8]) -> Result<(), String> {
        let mut out = self.out.lock().map_err(|_| "tunnel: lock poisoned")?;
        let Some(tls) = &self.tls else { return out.write_all(bytes).map_err(|e| e.to_string()) };
        while !bytes.is_empty() {
            let mut sealed = Vec::new();
            {
                let mut tls = tls.lock().map_err(|_| "tunnel: lock poisoned")?;
                let taken = tls.writer().write(bytes).map_err(|e| e.to_string())?;
                bytes = &bytes[taken..];
                while tls.wants_write() {
                    tls.write_tls(&mut sealed).map_err(|e| e.to_string())?;
                }
            }
            if sealed.is_empty() {
                return Err("The tunnel takes no more bytes".into());
            }
            out.write_all(&sealed).map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    /// The page's bytes in what the socket gave.
    fn opened(&self, mut raw: &[u8]) -> Result<Vec<u8>, String> {
        let Some(tls) = &self.tls else { return Ok(raw.to_vec()) };
        let mut plain = Vec::new();
        let mut tls = tls.lock().map_err(|_| "tunnel: lock poisoned")?;
        loop {
            let state = tls.process_new_packets().map_err(|e| e.to_string())?;
            let from = plain.len();
            plain.resize(from + state.plaintext_bytes_to_read(), 0);
            tls.reader().read_exact(&mut plain[from..]).map_err(|e| e.to_string())?;
            if raw.is_empty() {
                return Ok(plain);
            }
            if tls.read_tls(&mut raw).map_err(|e| e.to_string())? == 0 {
                return Ok(plain);
            }
        }
    }
}

#[cfg(target_arch = "wasm32")]
fn pipe(_: TcpStream, _: &Target, _: &[(String, String)], _: &str) -> Result<(), String> {
    Err("Tunnels are not available in a page".into())
}

#[cfg(target_arch = "wasm32")]
fn random16() -> [u8; 16] {
    [0x5a; 16]
}

/// One local connection piped through one WebSocket until either end ends.
#[cfg(not(target_arch = "wasm32"))]
fn pipe(local: TcpStream, target: &Target, headers: &[(String, String)], server_id: &str) -> Result<(), String> {
    let opened = identified(target, headers, server_id).and_then(|mut stream| {
        let pending = handshake(&mut stream, target, headers)?;
        Ok((stream, pending))
    });
    // The page only sees its connection close, so this line is all that tells why.
    let (stream, mut pending) = opened.inspect_err(|error| eprintln!("[dev-tunnel] could not open {}: {error}", target.path))?;
    let (wire, input, come) = Wire::of(stream)?;
    pending.extend(come);
    let wire = Arc::new(wire);
    let control = input.try_clone().map_err(|e| e.to_string())?;
    {
        let (wire, control) = (wire.clone(), control.try_clone().map_err(|e| e.to_string())?);
        let mut local = local.try_clone().map_err(|e| e.to_string())?;
        std::thread::spawn(move || {
            let mut buffer = vec![0u8; 64 * 1024];
            while let Ok(read @ 1..) = local.read(&mut buffer) {
                if wire.send(&frame(0x2, &buffer[..read])).is_err() {
                    break;
                }
            }
            let _ = wire.send(&frame(0x8, &1000u16.to_be_bytes()));
            // Ends the wait for the runtime's next bytes below.
            let _ = control.shutdown(Shutdown::Both);
        });
    }

    let mut local_out = local;
    let result = forward(&wire, input, &mut local_out, pending);
    let _ = local_out.shutdown(if result.is_ok() { Shutdown::Write } else { Shutdown::Both });
    let _ = control.shutdown(Shutdown::Both);
    result
}

#[cfg(not(target_arch = "wasm32"))]
fn dial(target: &Target) -> Result<Stream, String> {
    let mut failed = "The runtime's host has no address".to_owned();
    let mut connected = None;
    for address in (target.host.as_str(), target.port).to_socket_addrs().map_err(|e| e.to_string())? {
        match TcpStream::connect_timeout(&address, CONNECT_TIMEOUT) {
            Ok(tcp) => {
                connected = Some(tcp);
                break;
            }
            Err(error) => failed = error.to_string(),
        }
    }
    let tcp = connected.ok_or(failed)?;
    tcp.set_nodelay(true).map_err(|e| e.to_string())?;
    tcp.set_read_timeout(Some(HANDSHAKE_TIMEOUT)).map_err(|e| e.to_string())?;
    if !target.tls {
        return Ok(Stream::Plain(tcp));
    }
    let config = net_trust::rustls_client_config().ok_or("No TLS roots")?;
    let name = rustls::pki_types::ServerName::try_from(target.host.clone()).map_err(|_| "Invalid TLS host name")?;
    let connection = rustls::ClientConnection::new(config, name).map_err(|e| e.to_string())?;
    Ok(Stream::Tls(Box::new(rustls::StreamOwned::new(connection, tcp))))
}

/// The runtime's frames to the local socket until either end ends.
#[cfg(not(target_arch = "wasm32"))]
fn forward(wire: &Wire, mut input: TcpStream, local_out: &mut TcpStream, mut pending: Vec<u8>) -> Result<(), String> {
    let mut buffer = vec![0u8; 64 * 1024];
    loop {
        while let Some((opcode, payload, used)) = parse_frame(&pending)? {
            pending.drain(..used);
            match opcode {
                0x0..=0x2 => local_out.write_all(&payload).map_err(|e| e.to_string())?,
                0x8 => return Ok(()),
                0x9 => wire.send(&frame(0xA, &payload))?,
                _ => {}
            }
        }
        match input.read(&mut buffer) {
            Ok(0) => return Ok(()),
            Ok(read) => pending.extend(wire.opened(&buffer[..read])?),
            Err(error) if error.kind() == ErrorKind::Interrupted => {}
            Err(error) => return Err(error.to_string()),
        }
    }
}

/// `target`'s address as a `Host` header names it.
#[cfg(not(target_arch = "wasm32"))]
fn authority(target: &Target) -> String {
    let host = if target.host.contains(':') { format!("[{}]", target.host) } else { target.host.clone() };
    let default_port = if target.tls { 443 } else { 80 };
    if target.port == default_port { host } else { format!("{host}:{}", target.port) }
}

/// Reads an answer's head into `response` and returns where its body begins.
#[cfg(not(target_arch = "wasm32"))]
fn read_head(stream: &mut Stream, response: &mut Vec<u8>) -> Result<usize, String> {
    let deadline = Instant::now() + HANDSHAKE_TIMEOUT;
    let mut buffer = [0u8; 4096];
    loop {
        if let Some(at) = response.windows(4).position(|w| w == b"\r\n\r\n") {
            return Ok(at + 4);
        }
        if response.len() > MAX_HEADER_BYTES || Instant::now() > deadline {
            return Err("The tunnel's handshake failed".into());
        }
        let read = stream.read(&mut buffer).map_err(|_| "The tunnel's handshake failed".to_owned())?;
        if read == 0 {
            return Err("The tunnel's handshake failed".into());
        }
        response.extend_from_slice(&buffer[..read]);
    }
}

/// A connection to `target` whose server has given itself `server_id`, before any credential goes
/// there: another server may have taken the address or the SSH tunnel's port. A proxy in front that
/// lets nobody ask without the machine's own headers gets those, never the token. A server that
/// closes after each answer is dialled once more, right away. Empty `server_id`: it gave none.
#[cfg(not(target_arch = "wasm32"))]
fn identified(target: &Target, headers: &[(String, String)], server_id: &str) -> Result<Stream, String> {
    let mut way = dial(target)?;
    if server_id.is_empty() {
        return Ok(way);
    }
    let door: Vec<_> = headers.iter().filter(|(name, _)| !["authorization", "cookie"].contains(&name.to_ascii_lowercase().as_str())).cloned().collect();
    let (mut named, mut kept) = ask_id(&mut way, target, &[]).unwrap_or((None, false));
    if named.is_none() && !door.is_empty() {
        if !kept {
            way = dial(target)?;
        }
        (named, kept) = ask_id(&mut way, target, &door)?;
    }
    if named.as_deref() != Some(server_id) {
        return Err("Another server answers at this address now".into());
    }
    if kept { Ok(way) } else { dial(target) }
}

/// The id the server on `stream` gives itself, and whether the connection can carry another request.
#[cfg(not(target_arch = "wasm32"))]
fn ask_id(stream: &mut Stream, target: &Target, headers: &[(String, String)]) -> Result<(Option<String>, bool), String> {
    let mut request = format!("GET {} HTTP/1.1\r\nHost: {}\r\nAccept: application/json\r\nAccept-Encoding: identity\r\n", target.health, authority(target));
    for (name, value) in headers {
        request.push_str(&format!("{name}: {value}\r\n"));
    }
    request.push_str("\r\n");
    stream.write_all(request.as_bytes()).and_then(|()| stream.flush()).map_err(|e| e.to_string())?;
    let mut response = Vec::new();
    let end = read_head(stream, &mut response)?;
    let head = String::from_utf8_lossy(&response[..end]).to_ascii_lowercase();
    let field = |name: &str| head.lines().filter_map(|line| line.split_once(':')).find(|(key, _)| key.trim() == name).map(|(_, value)| value.trim().to_owned());
    let chunked = field("transfer-encoding").is_some_and(|value| value.contains("chunked"));
    let length = field("content-length").and_then(|value| value.parse::<usize>().ok());
    let deadline = Instant::now() + HANDSHAKE_TIMEOUT;
    let mut buffer = [0u8; 4096];
    let mut ended = false;
    let (body, used) = loop {
        let raw = &response[end..];
        let whole = if chunked { unchunked(raw)? } else { length.filter(|length| raw.len() >= *length).map(|length| (raw[..length].to_vec(), length)) };
        if let Some(whole) = whole {
            break whole;
        }
        if ended {
            break (if chunked || length.is_some() { Vec::new() } else { raw.to_vec() }, raw.len());
        }
        if raw.len() > MAX_HEALTH_BYTES || Instant::now() > deadline {
            return Err("The server did not say who it is".into());
        }
        let read = stream.read(&mut buffer).map_err(|e| e.to_string())?;
        ended = read == 0;
        response.extend_from_slice(&buffer[..read]);
    };
    let kept = !ended && head.starts_with("http/1.1") && response.len() == end + used && !field("connection").is_some_and(|value| value.contains("close"));
    let ok = head.split(' ').nth(1) == Some("200");
    let named = serde_json::from_slice::<Value>(&body).ok().filter(|_| ok).and_then(|answer| answer.get("serverId")?.as_str().map(str::to_owned));
    Ok((named, kept))
}

/// A whole chunked body at the start of `raw` and its length there; `None` until all of it is there.
#[cfg(not(target_arch = "wasm32"))]
fn unchunked(raw: &[u8]) -> Result<Option<(Vec<u8>, usize)>, String> {
    let line_end = |from: usize| raw.get(from..)?.windows(2).position(|w| w == b"\r\n").map(|at| from + at);
    let (mut body, mut at) = (Vec::new(), 0);
    while let Some(end) = line_end(at) {
        let size = std::str::from_utf8(&raw[at..end]).ok().and_then(|line| usize::from_str_radix(line.split(';').next()?.trim(), 16).ok())
            .filter(|size| *size <= MAX_HEALTH_BYTES).ok_or("The server did not say who it is")?;
        at = end + 2;
        if size == 0 {
            while let Some(end) = line_end(at) {
                if end == at {
                    return Ok(Some((body, end + 2)));
                }
                at = end + 2;
            }
            return Ok(None);
        }
        let Some(chunk) = raw.get(at..at + size) else { return Ok(None) };
        body.extend_from_slice(chunk);
        at += size + 2;
    }
    Ok(None)
}

/// The `Sec-WebSocket-Accept` a server answers `key` with (RFC 6455 §4.2.2).
#[cfg(not(target_arch = "wasm32"))]
fn accept_of(key: &str) -> String {
    let digest = ring::digest::digest(&ring::digest::SHA1_FOR_LEGACY_USE_ONLY, format!("{key}{GUID}").as_bytes());
    crate::open_in::base64(digest.as_ref())
}

#[cfg(not(target_arch = "wasm32"))]
fn handshake(stream: &mut Stream, target: &Target, headers: &[(String, String)]) -> Result<Vec<u8>, String> {
    let key = crate::open_in::base64(&random16());
    let host = authority(target);
    let mut request = format!(
        "GET {} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n",
        target.path
    );
    for (name, value) in headers {
        request.push_str(&format!("{name}: {value}\r\n"));
    }
    request.push_str("\r\n");
    stream.write_all(request.as_bytes()).and_then(|()| stream.flush()).map_err(|e| e.to_string())?;
    let mut response = Vec::new();
    let end = read_head(stream, &mut response)?;
    let head = String::from_utf8_lossy(&response[..end]);
    let mut lines = head.split("\r\n");
    if !lines.next().is_some_and(|status| status.starts_with("HTTP/1.1 101")) {
        return Err("The runtime refused the tunnel".into());
    }
    let accept = lines
        .filter_map(|line| line.split_once(':'))
        .find(|(name, _)| name.trim().eq_ignore_ascii_case("sec-websocket-accept"))
        .map(|(_, value)| value.trim().to_owned())
        .unwrap_or_default();
    if accept != accept_of(&key) {
        return Err("The runtime answered the tunnel wrongly".into());
    }
    Ok(response[end..].to_vec())
}

#[cfg(not(target_arch = "wasm32"))]
fn random16() -> [u8; 16] {
    use ring::rand::SecureRandom;
    let mut bytes = [0u8; 16];
    let _ = ring::rand::SystemRandom::new().fill(&mut bytes);
    bytes
}

/// A masked client frame (RFC 6455 §5.2), final, of `opcode`.
fn frame(opcode: u8, payload: &[u8]) -> Vec<u8> {
    let mask: [u8; 4] = random16()[..4].try_into().unwrap_or([0x5a; 4]);
    let mut out = Vec::with_capacity(payload.len() + 14);
    out.push(0x80 | opcode);
    match payload.len() {
        len @ 0..=125 => out.push(0x80 | len as u8),
        len @ 126..=65535 => {
            out.push(0x80 | 126);
            out.extend_from_slice(&(len as u16).to_be_bytes());
        }
        len => {
            out.push(0x80 | 127);
            out.extend_from_slice(&(len as u64).to_be_bytes());
        }
    }
    out.extend_from_slice(&mask);
    out.extend(payload.iter().enumerate().map(|(i, b)| b ^ mask[i % 4]));
    out
}

/// A complete frame at the start of `bytes`: its opcode, unmasked payload
/// and length; `None` until all of it is there.
fn parse_frame(bytes: &[u8]) -> Result<Option<(u8, Vec<u8>, usize)>, String> {
    if bytes.len() < 2 {
        return Ok(None);
    }
    let opcode = bytes[0] & 0x0f;
    let masked = bytes[1] & 0x80 != 0;
    let (length, mut at) = match bytes[1] & 0x7f {
        126 if bytes.len() >= 4 => (u64::from(u16::from_be_bytes([bytes[2], bytes[3]])), 4),
        127 if bytes.len() >= 10 => (u64::from_be_bytes(bytes[2..10].try_into().unwrap_or_default()), 10),
        126 | 127 => return Ok(None),
        length => (u64::from(length), 2),
    };
    if length > MAX_FRAME {
        return Err("A tunnel frame is too large".into());
    }
    let mask = if masked {
        if bytes.len() < at + 4 {
            return Ok(None);
        }
        let mask = [bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]];
        at += 4;
        Some(mask)
    } else {
        None
    };
    let end = at + length as usize;
    if bytes.len() < end {
        return Ok(None);
    }
    let mut payload = bytes[at..end].to_vec();
    if let Some(mask) = mask {
        for (i, byte) in payload.iter_mut().enumerate() {
            *byte ^= mask[i % 4];
        }
    }
    Ok(Some((opcode, payload, end)))
}

#[cfg(test)]
mod tests {
    use super::{checked_headers, frame, parse_frame, upstream_directory, websocket_target};

    #[test]
    fn a_tunnel_carries_its_own_servers_credentials_while_the_way_there_is_open() {
        use std::sync::{Arc, atomic::{AtomicBool, Ordering}};
        let open = Arc::new(AtomicBool::new(true));
        let hub = opencode_kit::client::Server::anonymous("http://box.test").with_authorization("Bearer box")
            .with_request_headers(vec![("X-Door".into(), "box".into())])
            .while_open({ let open = open.clone(); move || open.load(Ordering::Acquire) });
        let pair = |name: &str, value: &str| (name.to_owned(), value.to_owned());
        assert_eq!(super::own_headers(&hub, &[]).unwrap(), [pair("Authorization", "Bearer box"), pair("X-Door", "box")]);
        assert_eq!(super::own_headers(&hub, &[pair("authorization", "Bearer given")]).unwrap(), [pair("X-Door", "box")]);
        open.store(false, Ordering::Release);
        assert!(super::own_headers(&hub, &[]).is_err());
    }


    /// The requests a stub server got while a tunnel to it opened: path, token, door header.
    /// It answers `/health` through `answer(door)` and refuses the tunnel.
    fn requests_of_a_tunnel(server_id: &str, answer: fn(&str) -> &'static str) -> Vec<(String, String, String)> {
        use std::{io::{Read, Write}, net::{TcpListener, TcpStream}, sync::{Arc, Mutex}};
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let seen: Arc<Mutex<Vec<(String, String, String)>>> = Arc::default();
        let log = seen.clone();
        std::thread::spawn(move || {
            for mut socket in listener.incoming().flatten() {
                let log = log.clone();
                std::thread::spawn(move || {
                    let (mut request, mut byte) = (Vec::new(), [0u8; 1]);
                    while socket.read(&mut byte).is_ok_and(|read| read == 1) {
                        request.push(byte[0]);
                        if !request.ends_with(b"\r\n\r\n") { continue }
                        let text = String::from_utf8(std::mem::take(&mut request)).unwrap();
                        let field = |name: &str| text.lines().find_map(|line| line.strip_prefix(name)).unwrap_or_default().to_owned();
                        let (path, door) = (text.split(' ').nth(1).unwrap().to_owned(), field("X-Door: "));
                        let reply = if path == "/health" { answer(&door) } else { "HTTP/1.1 403 No\r\nConnection: close\r\n\r\n" };
                        log.lock().unwrap().push((path, field("Authorization: "), door));
                        let _ = socket.write_all(reply.as_bytes());
                        if reply.contains("Connection: close") { return }
                    }
                });
            }
        });
        let target = websocket_target(&format!("http://{address}"), 5173, None).unwrap();
        let headers = [("Authorization".to_owned(), "Bearer box".to_owned()), ("X-Door".to_owned(), "key".to_owned())];
        assert!(super::pipe(TcpStream::connect(address).unwrap(), &target, &headers, server_id).is_err());
        let seen = seen.lock().unwrap().clone();
        seen
    }

    #[test]
    fn a_tunnel_gives_its_credentials_only_to_the_server_that_named_itself() {
        let ask = |token: &str, door: &str| ("/health".to_owned(), token.to_owned(), door.to_owned());
        let tunnel = ("/api/dev-tunnel?port=5173".to_owned(), "Bearer box".to_owned(), "key".to_owned());
        let other = |_: &str| "HTTP/1.1 200 OK\r\nContent-Length: 20\r\n\r\n{\"serverId\":\"other\"}";
        assert_eq!(requests_of_a_tunnel("mine", other), [ask("", "")]);
        let mine = |_: &str| "HTTP/1.1 200 OK\r\nContent-Length: 19\r\n\r\n{\"serverId\":\"mine\"}";
        assert_eq!(requests_of_a_tunnel("mine", mine), [ask("", ""), tunnel.clone()]);
        let closing = |_: &str| "HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n{\"serverId\":\"mine\"}";
        assert_eq!(requests_of_a_tunnel("mine", closing), [ask("", ""), tunnel.clone()]);
        let gated = |door: &str| match door {
            "key" => "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\n{\"ser\r\ne\r\nverId\":\"mine\"}\r\n0\r\n\r\n",
            _ => "HTTP/1.1 403 No\r\nContent-Length: 0\r\n\r\n",
        };
        assert_eq!(requests_of_a_tunnel("mine", gated), [ask("", ""), ask("", "key"), tunnel.clone()]);
        assert_eq!(requests_of_a_tunnel("", other), [tunnel], "a server that never named itself is not asked");
    }

    /// The stub runtimes here answer with [`super::accept_of`] too, so only the RFC's own example
    /// (§1.3) shows that a real server's answer is taken.
    #[test]
    fn a_real_servers_handshake_answer_is_the_expected_one() {
        assert_eq!(super::accept_of("dGhlIHNhbXBsZSBub25jZQ=="), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");
    }

    /// A runtime whose tunnel answers every message with the same bytes, and closes on `bye`.
    fn echoing_runtime() -> std::net::SocketAddr {
        use std::{io::{Read, Write}, net::TcpListener};
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            for mut socket in listener.incoming().flatten() {
                std::thread::spawn(move || {
                    let (mut request, mut byte) = (Vec::new(), [0u8; 1]);
                    while !request.ends_with(b"\r\n\r\n") {
                        socket.read_exact(&mut byte).unwrap();
                        request.push(byte[0]);
                    }
                    let text = String::from_utf8(request).unwrap();
                    let key = text.lines().find_map(|line| line.strip_prefix("Sec-WebSocket-Key: ")).unwrap();
                    let accept = super::accept_of(key);
                    write!(socket, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept}\r\n\r\n").unwrap();
                    let (mut pending, mut buffer) = (Vec::new(), vec![0u8; 64 * 1024]);
                    loop {
                        while let Some((opcode, payload, used)) = parse_frame(&pending).unwrap() {
                            pending.drain(..used);
                            let end = opcode == 0x8 || payload == b"bye";
                            socket.write_all(&frame(if end { 0x8 } else { opcode }, &payload)).unwrap();
                            if end { return }
                        }
                        match socket.read(&mut buffer) {
                            Ok(0) | Err(_) => return,
                            Ok(read) => pending.extend_from_slice(&buffer[..read]),
                        }
                    }
                });
            }
        });
        address
    }

    /// The browser's end of a tunnel to [`echoing_runtime`].
    fn echoing_tunnel() -> std::net::TcpStream {
        let target = websocket_target(&format!("http://{}", echoing_runtime()), 5173, None).unwrap();
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let browser = std::net::TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        let (local, _) = listener.accept().unwrap();
        std::thread::spawn(move || super::pipe(local, &target, &[], ""));
        browser.set_nodelay(true).unwrap();
        browser.set_read_timeout(Some(std::time::Duration::from_secs(20))).unwrap();
        browser
    }

    #[test]
    fn a_page_that_keeps_its_connection_waits_for_nothing_but_the_network() {
        use std::io::{Read, Write};
        let mut browser = echoing_tunnel();
        let mut answer = [0u8; 4];
        browser.write_all(b"warm").unwrap();
        browser.read_exact(&mut answer).unwrap();
        let mut waits: Vec<_> = (0..40).map(|_| {
            // The page is quiet between two requests, as with a dev server's update socket.
            std::thread::sleep(std::time::Duration::from_millis(7));
            let asked = std::time::Instant::now();
            browser.write_all(b"ping").unwrap();
            browser.read_exact(&mut answer).unwrap();
            assert_eq!(&answer, b"ping");
            asked.elapsed()
        }).collect();
        waits.sort();
        assert!(waits[20] < std::time::Duration::from_millis(10), "half of the requests waited longer than {:?}, the slowest {:?}", waits[20], waits[39]);
    }

    #[test]
    fn a_tunnel_carries_much_both_ways_at_once_and_ends_with_the_runtime() {
        use std::io::{Read, Write};
        let mut browser = echoing_tunnel();
        let sent: Vec<u8> = (0..6_000_000u32).map(|at| (at % 251) as u8).collect();
        let mut upload = browser.try_clone().unwrap();
        let given = sent.clone();
        let sending = std::thread::spawn(move || upload.write_all(&given).unwrap());
        let mut received = vec![0u8; sent.len()];
        browser.read_exact(&mut received).unwrap();
        sending.join().unwrap();
        assert!(received == sent, "the bytes changed on the way");
        browser.write_all(b"bye").unwrap();
        assert_eq!(browser.read(&mut [0u8; 8]).unwrap(), 0);
    }

    #[test]
    fn a_relay_tunnel_keeps_a_large_upload_and_the_end_of_an_answer() {
        use std::io::{Read, Write};
        let window = "relay-test".to_owned();
        let opened = super::DevTunnel::open_relay(window.clone(), "box".into(), 5173, "host".into()).unwrap();
        let port = serde_json::from_str::<serde_json::Value>(&opened).unwrap()["localPort"].as_u64().unwrap() as u16;
        let mut browser = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        browser.set_read_timeout(Some(std::time::Duration::from_secs(20))).unwrap();
        let runtime = tokio::runtime::Builder::new_current_thread().build().unwrap();
        let next = || runtime.block_on(super::DevTunnel::next_relay_event(window.clone()));
        let connected = next();
        assert_eq!(connected.kind, "connect");
        let post = |kind: &str, data: Vec<u8>| super::DevTunnel::relay_post(window.clone(), connected.connection_id.clone(), kind.into(), data);
        post("ready", Vec::new());

        let sent: Vec<u8> = (0..20_000_000u32).map(|at| (at % 251) as u8).collect();
        let (mut upload, given) = (browser.try_clone().unwrap(), sent.clone());
        let sending = std::thread::spawn(move || upload.write_all(&given).unwrap());
        // The UI is busy while the page sends more than may wait for it.
        std::thread::sleep(std::time::Duration::from_millis(300));
        let mut received = Vec::new();
        while received.len() < sent.len() {
            let event = next();
            assert_eq!(event.kind, "data", "closed after {} bytes", received.len());
            received.extend(event.data);
        }
        sending.join().unwrap();
        assert!(received == sent, "the upload changed on the way");

        for chunk in sent.chunks(64 * 1024) {
            post("data", chunk.to_vec());
        }
        post("close", Vec::new());
        std::thread::sleep(std::time::Duration::from_millis(100));
        let mut answer = Vec::new();
        browser.read_to_end(&mut answer).unwrap();
        assert!(answer == sent, "{} of {} bytes came", answer.len(), sent.len());
        assert_eq!(super::DevTunnel::close_relay_for_window(window.clone()), format!("[{port}]"));
    }

    #[test]
    fn frames_round_trip() {
        let sent = frame(0x2, b"hello");
        let (opcode, payload, used) = parse_frame(&sent).unwrap().unwrap();
        assert_eq!((opcode, payload.as_slice(), used), (0x2, &b"hello"[..], sent.len()));
        let long = vec![7u8; 70_000];
        assert_eq!(parse_frame(&frame(0x2, &long)).unwrap().unwrap().1, long);
        assert!(parse_frame(&sent[..3]).unwrap().is_none());
    }

    #[test]
    fn targets_the_runtimes_tunnel() {
        let target = websocket_target("https://box.example:8443/app", 5173, Some("/spaces/0123456789ab")).unwrap();
        assert!(target.tls);
        assert_eq!((target.host.as_str(), target.port), ("box.example", 8443));
        assert_eq!(target.path, "/app/api/dev-tunnel?port=5173&directory=%2Fspaces%2F0123456789ab");
        assert_eq!(target.health, "/app/health");
        assert_eq!(websocket_target("http://box.example/", 1, None).unwrap().path, "/api/dev-tunnel?port=1");
        assert!(websocket_target("ftp://x", 1, None).is_err());
        assert!(websocket_target("http://user@x", 1, None).is_err());
        assert!(upstream_directory("space:0123456789AB").is_err());
        assert!(checked_headers(r#"{"Host":"evil"}"#).is_err());
        assert!(checked_headers("{\"X-A\":\"b\\r\\nInjected: 1\"}").is_err());
    }
}
