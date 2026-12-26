use std::sync::Arc;
use std::time::Duration;

use nsh_core::access::{Access, Capabilities, WebOrigin, parse_url};
use nsh_core::prelude::*;
use nsh_core::runtime::{WebSocketConnection, open_paired_socket};
use opencode_kit::client::{ForwardedAnswer, Server};

use crate::sync::switch::{connection_number, on_own_server, same_connection, server_renamed};

/// One header of a bridged request or of the server's answer.
#[derive(Clone, Debug, PartialEq, JsObject)]
pub struct RouteHeader {
    /// The header's name, lower case.
    pub name: String,
    /// Its value.
    pub value: String,
}

/// What the server answered a bridged request.
#[derive(Clone, Debug, PartialEq, JsObject)]
pub struct RouteAnswer {
    /// The status code.
    pub status: u16,
    /// The answer's headers, without the ones that set or ask for credentials.
    pub headers: Vec<RouteHeader>,
    /// The body.
    pub body: Vec<u8>,
}

/// One step of a streamed route, in order: `open` once the server answered,
/// then `bytes` for each piece of the body, then `end` or `error`.
#[derive(Clone, Debug, PartialEq, JsObject)]
pub struct RouteStreamEvent {
    /// `open`, `bytes`, `end` or `error`.
    pub kind: String,
    /// The answer's status (`open`).
    pub status: Option<u16>,
    /// The answer's content type (`open`).
    pub content_type: Option<String>,
    /// The answer's declared byte length (`open`).
    pub content_length: Option<String>,
    /// A piece of the body (`bytes`).
    pub bytes: Option<Vec<u8>>,
    /// Why the stream stopped (`error`).
    pub message: Option<String>,
}

impl RouteStreamEvent {
    pub(super) fn new(kind: &str) -> Self {
        Self { kind: kind.to_owned(), status: None, content_type: None, content_length: None, bytes: None, message: None }
    }

    pub(super) fn open(status: u16, content_type: String, content_length: Option<u64>) -> Self {
        Self {
            status: Some(status),
            content_type: Some(content_type),
            content_length: content_length.map(|length| length.to_string()),
            ..Self::new("open")
        }
    }

    pub(super) fn bytes(bytes: &[u8]) -> Self {
        Self { bytes: Some(bytes.to_vec()), ..Self::new("bytes") }
    }

    pub(super) fn error(message: &str) -> Self {
        Self { message: Some(message.to_owned()), ..Self::new("error") }
    }
}

const TIMEOUT: Duration = Duration::from_secs(60);
const BODY_LIMIT: u64 = 64 << 20;
/// The server answers this with the new id it gives itself.
const RESET_IDENTITY: &str = "/api/openchamber/relay/reset-identity";

/// packages/ui's requests to the OpenChamber server, sent through the
/// connection `Data.connect` made, with its transport and its credential.
#[module]
pub struct Routes;

#[module]
impl Routes {
    /// The base of the connection that would receive a bridged request.
    pub fn connected_base() -> Option<String> {
        crate::sync::hub().map(|server| server.base)
    }

    /// Opens the terminal upgrade on the connected hub with its HTTP origin.
    /// The resolver's URL may carry a short-lived credential, so handshake
    /// tracing and raw connector errors must not expose it.
    pub async fn terminal_socket(url: String, connection: Option<f64>, mut sys: System) -> Result<Instance<WebSocketConnection>, String> {
        let base = socket_base(connection)?;
        let origin = WebOrigin::parse(&base).map_err(|_| "Invalid native hub origin")?.to_string();
        let ws_origin = format!("ws{}", &origin["http".len()..]);
        let route = url.strip_prefix(&ws_origin).ok_or("Terminal socket has a different origin")?;
        if route_path(route)?.split('?').next() != Some("/api/terminal/ws") {
            return Err("Invalid terminal socket route".into());
        }
        // Data.connect already authorizes native requests to this hub. Give
        // only this upgrade that same reach, without changing the VM's access.
        // Preserve the embedding host's grant, refusal hook and quota.
        sys.access = Arc::new(Access {
            declared: socket_capabilities(&origin, "/api/terminal/ws")?,
            granted: sys.access.granted.clone(),
        });
        let socket = still_there(connection, open_paired_socket(url, origin, sys)).await?
            .map_err(|_| "Terminal socket connection refused")?;
        Ok(Instance::new(socket))
    }

    pub async fn guest_surface_socket(url: String, connection: Option<f64>, mut sys: System) -> Result<Instance<WebSocketConnection>, String> {
        let base = socket_base(connection)?;
        let origin = WebOrigin::parse(&base).map_err(|_| "Invalid native hub origin")?.to_string();
        let path = guest_surface_socket_path(&base, &origin, &url)?;
        sys.access = Arc::new(Access {
            declared: socket_capabilities(&origin, path)?,
            granted: sys.access.granted.clone(),
        });
        let socket = still_there(connection, open_paired_socket(url, origin, sys)).await?
            .map_err(|_| "Guest surface socket connection refused")?;
        Ok(Instance::new(socket))
    }

    pub async fn dictation_socket(url: String, connection: Option<f64>, mut sys: System) -> Result<Instance<WebSocketConnection>, String> {
        let base = socket_base(connection)?;
        let origin = WebOrigin::parse(&base).map_err(|_| "Invalid native hub origin")?.to_string();
        let path = dictation_socket_path(&base, &origin, &url)?;
        sys.access = Arc::new(Access {
            declared: socket_capabilities(&origin, path)?,
            granted: sys.access.granted.clone(),
        });
        let socket = still_there(connection, open_paired_socket(url, origin, sys)).await?
            .map_err(|_| "Dictation socket connection refused")?;
        Ok(Instance::new(socket))
    }

    /// Sends one request to the connected OpenChamber server. `path` is the
    /// route with its query (`/api/config?directory=…`), never a URL; the
    /// connection's credential goes with it, and of `headers` only the
    /// server's own (`x-opencode-*`, `x-openchamber-*`), `accept`,
    /// `content-type`, the conditional ones and `last-event-id` go. An error
    /// status is an answer; it rejects before `Data.connect`, for a method
    /// other than GET, HEAD, POST, PUT, PATCH and DELETE, for a path that is
    /// not one, and when the transport fails. With `connection` (`ServerConnection.number`) it
    /// also rejects once the app is on another one, also at the same address.
    pub async fn request(method: String, path: String, headers: Vec<RouteHeader>, body: Option<Vec<u8>>, expected_base: Option<String>, connection: Option<f64>) -> Result<RouteAnswer, String> {
        let method = route_method(&method)?;
        let path = route_path(&path)?.to_owned();
        same_connection(connection)?;
        let server = crate::sync::hub().ok_or("not connected")?;
        if expected_base.as_deref().is_some_and(|base| base != server.base) {
            return Err("The native connection changed before the request was sent".into());
        }
        let resets = method == "POST" && path == RESET_IDENTITY;
        let number = connection_number();
        let answer = send_route(server.clone(), method, path, forwarded_headers(headers), body).await?;
        if resets && answer.status == 200
            && let Some(id) = serde_json::from_slice::<serde_json::Value>(&answer.body).ok().and_then(|said| said.get("serverId")?.as_str().map(str::to_owned))
        {
            server.renamed(&id);
            server_renamed(number, &id);
        }
        Ok(answer)
    }

    /// Opens a streamed GET of `path` on the connected OpenChamber server (an
    /// event stream, whose body `request` would wait on forever) and returns
    /// the stream's id for `readStream` and `closeStream`. Of `headers` the
    /// same go as for `request`, with the connection's credential. The stream
    /// has no overall deadline; 75 seconds without a byte, longer than any
    /// heartbeat the server sends, ends it as `error`. Rejects before
    /// `Data.connect` and for an invalid path. The web supports file downloads
    /// here; live event feeds have their own browser reader.
    pub fn open_stream(path: String, headers: Vec<RouteHeader>, expected_base: Option<String>, connection: Option<f64>) -> Result<u32, String> {
        let path = route_path(&path)?.to_owned();
        same_connection(connection)?;
        let server = crate::sync::hub().ok_or("not connected")?;
        if expected_base.as_deref().is_some_and(|base| base != server.base) {
            return Err("The native connection changed before the stream was opened".into());
        }
        open_route_stream(server, path, forwarded_headers(headers))
    }

    /// Streams whether this machine's own server has work (`/api/desktop/work`), also while the
    /// windows show another server: this machine stays awake for its own work.
    pub fn open_work_stream() -> Result<u32, String> {
        let own = crate::server_service::ready_origin().and_then(|origin| crate::sync::own_server(&origin).ok());
        let server = own.or_else(|| on_own_server().then(crate::sync::hub).flatten()).ok_or("not connected")?;
        open_route_stream(server, "/api/desktop/work".into(), Vec::new())
    }

    /// The stream's next steps, in order, waiting for at least one: `open`
    /// with the status and content type, `bytes` as the body arrives, then
    /// `end` or `error`. None once the stream is over or closed.
    pub async fn read_stream(id: u32) -> Vec<RouteStreamEvent> {
        read_route_stream(id).await
    }

    /// Stops a stream `openStream` opened; its reads return nothing more.
    pub fn close_stream(id: u32) {
        close_route_stream(id);
    }
}

/// The base a socket opens on, while the connection it was asked for is still the one and its way open.
fn socket_base(connection: Option<f64>) -> Result<String, String> {
    same_connection(connection)?;
    let server = crate::sync::hub().ok_or("not connected")?;
    if server.is_open() { Ok(server.base) } else { Err("The connection to the server is closed".into()) }
}

/// What `work` gave, unless the app left the server it is for while it was under way.
async fn still_there<T>(connection: Option<f64>, work: impl std::future::Future<Output = T>) -> Result<T, String> {
    let done = work.await;
    same_connection(connection).map(|()| done)
}

fn dictation_socket_path<'a>(base: &str, origin: &str, url: &'a str) -> Result<&'a str, String> {
    let ws_origin = format!("ws{}", &origin["http".len()..]);
    let route = url.strip_prefix(&ws_origin).ok_or("Dictation socket has a different origin")?;
    let path = route_path(route)?.split('?').next().unwrap_or_default();
    let prefix = parse_url(base).ok_or("Invalid native hub base")?.path.trim_end_matches('/');
    if path.strip_prefix(prefix) != Some("/api/dictation/ws") {
        return Err("Invalid dictation socket route".into());
    }
    Ok(path)
}

fn guest_surface_socket_path<'a>(base: &str, origin: &str, url: &'a str) -> Result<&'a str, String> {
    let ws_origin = format!("ws{}", &origin["http".len()..]);
    let route = url.strip_prefix(&ws_origin).ok_or("Guest surface socket has a different origin")?;
    let path = route_path(route)?.split('?').next().unwrap_or_default();
    let prefix = parse_url(base).ok_or("Invalid native hub base")?.path.trim_end_matches('/');
    let guest_id = path.strip_prefix(prefix)
        .and_then(|path| path.strip_prefix("/api/guests/"))
        .and_then(|path| path.strip_suffix("/surface/ws"))
        .ok_or("Invalid guest surface socket route")?;
    let mut id = guest_id.bytes();
    if !id.next().is_some_and(|byte| byte.is_ascii_lowercase())
        || !id.all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-') {
        return Err("Invalid guest surface socket route".into());
    }
    Ok(path)
}

fn socket_capabilities(origin: &str, path: &str) -> Result<Capabilities, String> {
    let parts = parse_url(origin).ok_or("Invalid native hub origin")?;
    let (scheme, default_port) = if parts.scheme == "https" { ("wss", 443) } else { ("ws", 80) };
    Capabilities::from_json(&serde_json::json!({
        "network": { "http": [{
            "host": parts.host,
            "port": parts.port.unwrap_or(default_port),
            "schemes": [scheme],
            "methods": ["GET"],
            "paths": [path]
        }] }
    })).map_err(|_| "Invalid native socket grant".to_owned())
}

#[cfg(not(target_arch = "wasm32"))]
fn open_route_stream(server: Server, path: String, headers: Vec<(String, String)>) -> Result<u32, String> {
    super::stream::open(server, path, headers)
}

#[cfg(target_arch = "wasm32")]
fn open_route_stream(server: Server, path: String, headers: Vec<(String, String)>) -> Result<u32, String> {
    super::web_file_stream::open(server, path, headers)
}

#[cfg(not(target_arch = "wasm32"))]
async fn read_route_stream(id: u32) -> Vec<RouteStreamEvent> {
    super::stream::read(id).await
}

#[cfg(target_arch = "wasm32")]
async fn read_route_stream(id: u32) -> Vec<RouteStreamEvent> {
    super::web_file_stream::read(id).await
}

#[cfg(not(target_arch = "wasm32"))]
fn close_route_stream(id: u32) {
    super::stream::close(id);
}

#[cfg(target_arch = "wasm32")]
fn close_route_stream(id: u32) {
    super::web_file_stream::close(id);
}

#[cfg(not(target_arch = "wasm32"))]
pub(crate) async fn send_route(server: Server, method: &'static str, path: String, headers: Vec<(String, String)>, body: Option<Vec<u8>>) -> Result<RouteAnswer, String> {
    crate::sync::off_thread(move || forward(&server, method, &path, &headers, body.as_deref())).await?
}

/// In a page the browser's own `fetch`: opencode-kit's blocking client there
/// holds the page while the request is out and refuses message pages and
/// file reads.
#[cfg(target_arch = "wasm32")]
pub(crate) async fn send_route(server: Server, method: &'static str, path: String, headers: Vec<(String, String)>, body: Option<Vec<u8>>) -> Result<RouteAnswer, String> {
    let url = format!("{}{path}", server.base);
    let answer = crate::sync::page_fetch::send(&server, method, &url, &headers, body.as_deref(), TIMEOUT, BODY_LIMIT).await?;
    Ok(answer_of(ForwardedAnswer { status: answer.status, headers: answer.headers, body: answer.body }))
}

#[cfg(not(target_arch = "wasm32"))]
fn forward(server: &Server, method: &str, path: &str, headers: &[(String, String)], body: Option<&[u8]>) -> Result<RouteAnswer, String> {
    let headers: Vec<(&str, &str)> = headers.iter().map(|(name, value)| (name.as_str(), value.as_str())).collect();
    match server.forward(method, path, &headers, body, TIMEOUT, BODY_LIMIT) {
        // How the other server is doing is asked without credentials, as before a sign-in; all else
        // is what it would say to a stranger, so the window asks to sign in.
        Err(error) if error.is_another_server() && method == "GET" && path == "/health" => {
            Server::anonymous(&server.base).forward(method, path, &headers, None, TIMEOUT, BODY_LIMIT)
        }
        Err(error) if error.is_another_server() => Ok(ForwardedAnswer {
            status: 401,
            headers: vec![("content-type".into(), "application/json".into())],
            body: b"{}".to_vec(),
        }),
        answer => answer,
    }
    .map(answer_of)
    .map_err(|error| error.to_string())
}

fn route_method(method: &str) -> Result<&'static str, String> {
    let upper = method.to_ascii_uppercase();
    ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]
        .into_iter()
        .find(|known| *known == upper)
        .ok_or_else(|| format!("{method} requests are not bridged"))
}

/// A path of the server: absolute, with no scheme, host, fragment,
/// backslash, space or control character.
fn route_path(path: &str) -> Result<&str, String> {
    let valid = path.starts_with('/') && !path.starts_with("//") && !path.contains(['\\', '#']) && path.bytes().all(|byte| byte.is_ascii_graphic());
    valid.then_some(path).ok_or_else(|| "a bridged request names a path of the server, such as /api/config".to_owned())
}

fn forwarded(name: &str) -> bool {
    matches!(name, "accept" | "content-type" | "if-none-match" | "if-match" | "if-modified-since" | "last-event-id")
        || name.starts_with("x-opencode-")
        || name.starts_with("x-openchamber-")
}

fn forwarded_headers(headers: Vec<RouteHeader>) -> Vec<(String, String)> {
    headers
        .into_iter()
        .map(|header| (header.name.to_ascii_lowercase(), header.value))
        .filter(|(name, value)| forwarded(name) && !value.contains(['\r', '\n']))
        .collect()
}

fn answer_of(answer: ForwardedAnswer) -> RouteAnswer {
    let headers = answer
        .headers
        .into_iter()
        .map(|(name, value)| (name.to_ascii_lowercase(), value))
        .filter(|(name, _)| !matches!(name.as_str(), "set-cookie" | "set-cookie2" | "www-authenticate" | "proxy-authenticate"))
        .map(|(name, value)| RouteHeader { name, value })
        .collect();
    RouteAnswer { status: answer.status, headers, body: answer.body }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    #[test]
    fn a_socket_that_opened_after_the_app_left_its_server_is_not_handed_out() {
        use std::{future::Future, pin::pin, task::{Context, Poll, Waker}};
        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
        let mut registry = nsh_core::prelude::Registry::new();
        registry.setup(|| {
            use crate::sync::switch::{ServerConnection, show};
            show(ServerConnection { number: 1.0, ..Default::default() });
            let answer = |leaves: bool| {
                let opening = async move { if leaves { show(ServerConnection { number: 2.0, ..Default::default() }) } };
                match pin!(super::still_there(Some(1.0), opening)).as_mut().poll(&mut Context::from_waker(Waker::noop())) {
                    Poll::Ready(answer) => answer,
                    Poll::Pending => panic!("it waits"),
                }
            };
            assert_eq!(answer(false), Ok(()));
            assert_eq!(answer(true), Err(crate::sync::switch::MOVED.into()));
        });
        core.set_components(registry);
    }

    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;

    fn header(name: &str, value: &str) -> RouteHeader {
        RouteHeader { name: name.into(), value: value.into() }
    }

    /// One request read by a fixture server, which answers it with `reply`.
    fn serve(reply: &'static str) -> (String, std::thread::JoinHandle<(String, Vec<String>, Vec<u8>)>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let hub = format!("http://{}", listener.local_addr().unwrap());
        let handle = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut request_line = String::new();
            reader.read_line(&mut request_line).unwrap();
            let mut headers = Vec::new();
            let mut length = 0;
            loop {
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                if line == "\r\n" {
                    break;
                }
                let line = line.trim_end().to_ascii_lowercase();
                if let Some(value) = line.strip_prefix("content-length: ") {
                    length = value.parse().unwrap();
                }
                headers.push(line);
            }
            let mut body = vec![0; length];
            reader.read_exact(&mut body).unwrap();
            stream.write_all(reply.as_bytes()).unwrap();
            (request_line.trim_end().to_owned(), headers, body)
        });
        (hub, handle)
    }

    #[test]
    fn sends_the_connection_credential_and_only_the_servers_own_headers() {
        let (hub, server) = serve("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nSet-Cookie: sid=1\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}");
        let hub = Server::anonymous(&hub).with_password("bridge-secret");
        let headers = forwarded_headers(vec![
            header("X-OpenCode-Directory", "/repo"),
            header("Content-Type", "application/json"),
            header("Authorization", "Bearer from-js"),
            header("Cookie", "sid=stolen"),
            header("X-Forwarded-Host", "elsewhere"),
            header("x-openchamber-settings-global", "1\r\nInjected: yes"),
        ]);
        let answer = forward(&hub, "PATCH", "/api/session/abc?directory=%2Frepo", &headers, Some(b"{\"title\":\"x\"}")).unwrap();
        let (line, sent, body) = server.join().unwrap();
        assert_eq!(line, "PATCH /api/session/abc?directory=%2Frepo HTTP/1.1");
        assert!(sent.contains(&"x-opencode-directory: /repo".to_owned()));
        assert!(sent.contains(&"content-type: application/json".to_owned()));
        let credentials: Vec<_> = sent.iter().filter(|line| line.starts_with("authorization:")).collect();
        assert_eq!(credentials, [&format!("authorization: basic {}", "b3BlbmNvZGU6YnJpZGdlLXNlY3JldA==".to_ascii_lowercase())]);
        assert!(!sent.iter().any(|line| line.starts_with("cookie:") || line.starts_with("x-forwarded-host:") || line.starts_with("injected:")));
        assert_eq!(body, b"{\"title\":\"x\"}");
        assert_eq!(answer.status, 200);
        assert_eq!(answer.body, b"{}");
        assert!(answer.headers.iter().any(|h| h.name == "content-type" && h.value == "application/json"));
        assert!(!answer.headers.iter().any(|h| h.name == "set-cookie"));
    }

    #[test]
    fn a_server_that_took_the_address_shows_as_one_to_sign_in_to() {
        use crate::server_identity_tests::{Stub, other};
        let stub = Stub::new(other);
        let hub = Server::anonymous(&stub.url()).with_password("bridge-secret").expecting("mine");
        let answer = forward(&hub, "GET", "/auth/session", &[], None).unwrap();
        assert_eq!((answer.status, answer.body), (401, b"{}".to_vec()));
        assert_eq!(forward(&hub, "POST", "/api/session", &[], Some(b"private")).unwrap().status, 401);
        let health = forward(&hub, "GET", "/health", &[], None).unwrap();
        assert!(health.status == 200 && String::from_utf8(health.body).unwrap().contains("isOpenCodeReady"));
        assert_eq!(stub.seen(), ["get /health"; 4]);
    }

    #[test]
    fn an_error_status_is_an_answer() {
        let (hub, server) = serve("HTTP/1.1 404 Not Found\r\nContent-Type: application/json\r\nContent-Length: 21\r\nConnection: close\r\n\r\n{\"error\":\"not found\"}");
        let answer = forward(&Server::anonymous(&hub), "GET", "/api/missing", &[], None).unwrap();
        server.join().unwrap();
        assert_eq!(answer.status, 404);
        assert_eq!(answer.body, b"{\"error\":\"not found\"}");
    }

    #[test]
    fn refuses_what_is_not_a_path_or_a_bridged_method() {
        for path in ["http://elsewhere/api", "//elsewhere/api", "api/config", "/api/a b", "/api/x#frag", "/api\\x", "/api/\u{7f}"] {
            assert!(route_path(path).is_err(), "{path}");
        }
        assert_eq!(route_path("/api/config?directory=%2Frepo"), Ok("/api/config?directory=%2Frepo"));
        assert!(route_method("CONNECT").is_err());
        assert_eq!(route_method("patch"), Ok("PATCH"));
    }
}
    #[test]
    fn terminal_grant_only_covers_the_selected_hub_upgrade() {
        let access = Access {
            declared: socket_capabilities("http://127.0.0.1:60712", "/api/terminal/ws").unwrap(),
            granted: None,
        };
        assert!(access.allows_websocket("ws://127.0.0.1:60712/api/terminal/ws?directory=%2Fwork"));
        for url in [
            "ws://127.0.0.1:57123/api/terminal/ws",
            "ws://localhost:60712/api/terminal/ws",
            "ws://127.0.0.1:60712/api/global/event/ws",
            "ws://127.0.0.1:60712/api/terminal/ws/extra",
            "wss://127.0.0.1:60712/api/terminal/ws",
        ] {
            assert!(!access.allows_websocket(url), "{url}");
        }
        assert!(!access.allows_http("GET", "http://127.0.0.1:60712/api/terminal/ws"));
    }

    #[test]
    fn dictation_grant_only_covers_the_dictation_upgrade_on_the_connected_base() {
        let origin = "https://hub.example";
        let base = "https://hub.example/app/";
        let url = "wss://hub.example/app/api/dictation/ws?oc_url_token=fixture";
        let path = dictation_socket_path(base, origin, url).unwrap();
        let access = Access { declared: socket_capabilities(origin, path).unwrap(), granted: None };
        assert!(access.allows_websocket(url));
        assert!(!access.allows_websocket("wss://hub.example/app/api/terminal/ws"));
        assert!(dictation_socket_path("http://127.0.0.1:60712", "http://127.0.0.1:60712", "ws://127.0.0.1:60712/api/dictation/ws").is_ok());
        for denied in [
            "wss://other.example/app/api/dictation/ws",
            "wss://hub.example.evil/app/api/dictation/ws",
            "ws://hub.example/app/api/dictation/ws",
            "wss://hub.example/api/dictation/ws",
            "wss://hub.example/app/api/dictation/ws/extra",
            "wss://hub.example/app/api/terminal/ws",
        ] {
            assert!(dictation_socket_path(base, origin, denied).is_err(), "{denied}");
        }
    }

    #[test]
    fn guest_surface_grant_only_covers_one_surface_on_the_connected_base() {
        let origin = "https://hub.example";
        let base = "https://hub.example/app/";
        let url = "wss://hub.example/app/api/guests/guest-1/surface/ws?oc_url_token=fixture";
        let path = guest_surface_socket_path(base, origin, url).unwrap();
        let access = Access {
            declared: socket_capabilities(origin, path).unwrap(),
            granted: None,
        };
        assert!(access.allows_websocket(url));
        assert!(!access.allows_websocket("wss://hub.example/app/api/guests/guest-2/surface/ws"));
        for denied in [
            "wss://other.example/app/api/guests/guest-1/surface/ws",
            "wss://hub.example/api/guests/guest-1/surface/ws",
            "wss://hub.example/app/api/guests/a%2fb/surface/ws",
            "wss://hub.example/app/api/guests/guest-1/surface/ws/other",
            "wss://hub.example/app/api/terminal/ws",
        ] {
            assert!(guest_surface_socket_path(base, origin, denied).is_err(), "{denied}");
        }
    }
