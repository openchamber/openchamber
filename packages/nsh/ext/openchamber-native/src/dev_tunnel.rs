//! Dev server tunnels for the browser panel (`desktop_dev_tunnel_*`), the
//! local end of `packages/web/server/lib/dev-tunnel`: a loopback listener on
//! this machine whose every connection is one WebSocket to the runtime's
//! `/api/dev-tunnel`, raw bytes both ways, nothing rewritten. The page then
//! loads `http://openchamber-preview.localhost:<port>/`.
//!
//! Direct runtimes dial the WebSocket here (a small RFC 6455 client over the
//! app's TLS roots, no new dependency), with the window's bearer and request
//! headers, never in the URL. Relay runtimes hand each connection to the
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
const MAX_FRAME: u64 = 16 * 1024 * 1024;
const RELAY_QUEUE_LIMIT: usize = 8 * 1024 * 1024;
const GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC11B65";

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
        let key = format!("direct|{}|{upstream}|{port}", base_url.trim());
        if let Some(existing) = tunnels().lock().map_err(|_| "tunnels: lock poisoned")?.listeners.get(&key) {
            return Ok(json!({ "localPort": existing.local_port, "reused": true }).to_string());
        }
        let local_port = listen(&key, String::new(), move |socket, registered| {
            let (target, mut headers) = (target.clone(), headers.clone());
            if let Some(hub) = &hub {
                let Ok(own) = own_headers(hub, &headers) else { return };
                headers.extend(own);
            }
            std::thread::spawn(move || {
                let _ = pipe(socket, &target, &headers);
                drop(registered);
            });
        })?;
        Ok(json!({ "localPort": local_port, "reused": false }).to_string())
    }

    /// Closes the direct listener for that runtime, port and upstream.
    pub fn close(base_url: String, port: u32, upstream: String) -> Option<u32> {
        let key = format!("direct|{}|{upstream}|{port}", base_url.trim());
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
                if queued.fetch_add(len, Ordering::AcqRel) + len > RELAY_QUEUE_LIMIT || writer.send(data).is_err() {
                    let _ = socket.shutdown(Shutdown::Both);
                }
            }
            "close" => {
                let _ = socket.shutdown(Shutdown::Both);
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
}

impl Clone for Target {
    fn clone(&self) -> Self {
        Target { tls: self.tls, host: self.host.clone(), port: self.port, path: self.path.clone() }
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
    let mut path = format!("/api/dev-tunnel?port={port}");
    if let Some(directory) = directory {
        path.push_str("&directory=");
        path.push_str(&directory.replace('/', "%2F"));
    }
    Ok(Target { tls, host, port: remote_port, path })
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

/// Closes every listener and its connections: they carry the credentials of the server the app leaves.
pub(crate) fn close_all() {
    let keys: Vec<String> = tunnels().lock().map(|tunnels| tunnels.listeners.keys().cloned().collect()).unwrap_or_default();
    for key in keys {
        close_listener(&key);
    }
    if let Ok(mut tunnels) = tunnels().lock() {
        for connection in tunnels.relay.drain().map(|(_, connection)| connection) {
            let _ = connection.socket.shutdown(Shutdown::Both);
        }
        tunnels.events.clear();
        tunnels.queued_bytes = 0;
    }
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
            let _ = browser.set_write_timeout(Some(Duration::from_secs(30)));
            for chunk in chunks {
                let failed = browser.write_all(&chunk).is_err();
                queued.fetch_sub(chunk.len(), Ordering::AcqRel);
                if failed {
                    let _ = browser.shutdown(Shutdown::Both);
                    break;
                }
            }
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
                    let Ok(mut tunnels) = tunnels().lock() else { break };
                    if tunnels.queued_bytes + read > RELAY_QUEUE_LIMIT {
                        break;
                    }
                    tunnels.queued_bytes += read;
                    tunnels.events.push_back(data_event(buffer[..read].to_vec()));
                    drop(tunnels);
                    relay_notify().notify_waiters();
                }
            }
        }
        relay_closed(close_event);
        drop(registered);
    });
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

trait Duplex: Read + Write + Send {}
impl<T: Read + Write + Send> Duplex for T {}

#[cfg(target_arch = "wasm32")]
fn pipe(_: TcpStream, _: &Target, _: &[(String, String)]) -> Result<(), String> {
    Err("Tunnels are not available in a page".into())
}

#[cfg(target_arch = "wasm32")]
fn random16() -> [u8; 16] {
    [0x5a; 16]
}

/// One local connection piped through one WebSocket until either end ends.
#[cfg(not(target_arch = "wasm32"))]
fn pipe(local: TcpStream, target: &Target, headers: &[(String, String)]) -> Result<(), String> {
    let address = (target.host.as_str(), target.port)
        .to_socket_addrs()
        .map_err(|e| e.to_string())?
        .next()
        .ok_or("The runtime's host has no address")?;
    let tcp = TcpStream::connect_timeout(&address, CONNECT_TIMEOUT).map_err(|e| e.to_string())?;
    tcp.set_nodelay(true).map_err(|e| e.to_string())?;
    tcp.set_read_timeout(Some(HANDSHAKE_TIMEOUT)).map_err(|e| e.to_string())?;
    let control = tcp.try_clone().map_err(|e| e.to_string())?;
    let mut stream: Box<dyn Duplex> = if target.tls {
        let config = net_trust::rustls_client_config().ok_or("No TLS roots")?;
        let name = rustls::pki_types::ServerName::try_from(target.host.clone()).map_err(|_| "Invalid TLS host name")?;
        let connection = rustls::ClientConnection::new(config, name).map_err(|e| e.to_string())?;
        Box::new(rustls::StreamOwned::new(connection, tcp))
    } else {
        Box::new(tcp)
    };
    let leftover = handshake(&mut stream, target, headers)?;
    control.set_read_timeout(Some(Duration::from_millis(50))).map_err(|e| e.to_string())?;
    let ws = Arc::new(Mutex::new(stream));
    let done = Arc::new(AtomicBool::new(false));

    {
        let (ws, done) = (ws.clone(), done.clone());
        let mut local = local.try_clone().map_err(|e| e.to_string())?;
        std::thread::spawn(move || {
            let mut buffer = vec![0u8; 64 * 1024];
            while !done.load(Ordering::Acquire) {
                match local.read(&mut buffer) {
                    Ok(0) | Err(_) => break,
                    Ok(read) => {
                        let frame = frame(0x2, &buffer[..read]);
                        let Ok(mut ws) = ws.lock() else { break };
                        if ws.write_all(&frame).and_then(|()| ws.flush()).is_err() {
                            break;
                        }
                    }
                }
            }
            done.store(true, Ordering::Release);
            if let Ok(mut ws) = ws.lock() {
                let _ = ws.write_all(&frame(0x8, &1000u16.to_be_bytes()));
                let _ = ws.flush();
            }
        });
    }

    let mut local_out = local;
    let result = forward(&ws, &done, &mut local_out, leftover);
    done.store(true, Ordering::Release);
    let _ = local_out.shutdown(if result.is_ok() { Shutdown::Write } else { Shutdown::Both });
    let _ = control.shutdown(Shutdown::Both);
    result
}

/// The runtime's frames to the local socket until either end ends.
#[cfg(not(target_arch = "wasm32"))]
fn forward(
    ws: &Mutex<Box<dyn Duplex>>,
    done: &AtomicBool,
    local_out: &mut TcpStream,
    leftover: Vec<u8>,
) -> Result<(), String> {
    let mut pending = leftover;
    let mut buffer = vec![0u8; 64 * 1024];
    while !done.load(Ordering::Acquire) {
        while let Some((opcode, payload, used)) = parse_frame(&pending)? {
            pending.drain(..used);
            match opcode {
                0x0 | 0x1 | 0x2 => local_out.write_all(&payload).map_err(|e| e.to_string())?,
                0x8 => {
                    done.store(true, Ordering::Release);
                    break;
                }
                0x9 => {
                    let pong = frame(0xA, &payload);
                    let mut ws = ws.lock().map_err(|_| "tunnel: lock poisoned")?;
                    ws.write_all(&pong).and_then(|()| ws.flush()).map_err(|e| e.to_string())?;
                }
                _ => {}
            }
        }
        if done.load(Ordering::Acquire) {
            break;
        }
        let read = {
            let mut ws = ws.lock().map_err(|_| "tunnel: lock poisoned")?;
            ws.read(&mut buffer)
        };
        match read {
            Ok(0) => break,
            Ok(read) => pending.extend_from_slice(&buffer[..read]),
            Err(error) if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
            Err(error) => return Err(error.to_string()),
        }
    }
    Ok(())
}

#[cfg(not(target_arch = "wasm32"))]
fn handshake(stream: &mut Box<dyn Duplex>, target: &Target, headers: &[(String, String)]) -> Result<Vec<u8>, String> {
    let key = crate::open_in::base64(&random16());
    let host = if target.host.contains(':') { format!("[{}]", target.host) } else { target.host.clone() };
    let default_port = if target.tls { 443 } else { 80 };
    let host = if target.port == default_port { host } else { format!("{host}:{}", target.port) };
    let mut request = format!(
        "GET {} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n",
        target.path
    );
    for (name, value) in headers {
        request.push_str(&format!("{name}: {value}\r\n"));
    }
    request.push_str("\r\n");
    stream.write_all(request.as_bytes()).and_then(|()| stream.flush()).map_err(|e| e.to_string())?;
    let deadline = Instant::now() + HANDSHAKE_TIMEOUT;
    let mut response = Vec::new();
    let mut buffer = [0u8; 4096];
    let end = loop {
        if let Some(at) = response.windows(4).position(|w| w == b"\r\n\r\n") {
            break at + 4;
        }
        if response.len() > MAX_HEADER_BYTES || Instant::now() > deadline {
            return Err("The tunnel's handshake failed".into());
        }
        let read = stream.read(&mut buffer).map_err(|_| "The tunnel's handshake failed".to_owned())?;
        if read == 0 {
            return Err("The tunnel's handshake failed".into());
        }
        response.extend_from_slice(&buffer[..read]);
    };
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
    let digest = ring::digest::digest(&ring::digest::SHA1_FOR_LEGACY_USE_ONLY, format!("{key}{GUID}").as_bytes());
    if accept != crate::open_in::base64(digest.as_ref()) {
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
        assert_eq!(target.path, "/api/dev-tunnel?port=5173&directory=%2Fspaces%2F0123456789ab");
        assert!(websocket_target("ftp://x", 1, None).is_err());
        assert!(websocket_target("http://user@x", 1, None).is_err());
        assert!(upstream_directory("space:0123456789AB").is_err());
        assert!(checked_headers(r#"{"Host":"evil"}"#).is_err());
        assert!(checked_headers("{\"X-A\":\"b\\r\\nInjected: 1\"}").is_err());
    }
}
