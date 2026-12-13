use std::time::Duration;

use nsh_core::prelude::*;
use opencode_kit::client::{ForwardedAnswer, Server};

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
    /// A piece of the body (`bytes`).
    pub bytes: Option<Vec<u8>>,
    /// Why the stream stopped (`error`).
    pub message: Option<String>,
}

impl RouteStreamEvent {
    pub(super) fn new(kind: &str) -> Self {
        Self { kind: kind.to_owned(), status: None, content_type: None, bytes: None, message: None }
    }

    pub(super) fn open(status: u16, content_type: String) -> Self {
        Self { status: Some(status), content_type: Some(content_type), ..Self::new("open") }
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

    /// Sends one request to the connected OpenChamber server. `path` is the
    /// route with its query (`/api/config?directory=…`), never a URL; the
    /// connection's credential goes with it, and of `headers` only the
    /// server's own (`x-opencode-*`, `x-openchamber-*`), `accept`,
    /// `content-type`, the conditional ones and `last-event-id` go. An error
    /// status is an answer; it rejects before `Data.connect`, for a method
    /// other than GET, HEAD, POST, PUT, PATCH and DELETE, for a path that is
    /// not one, and when the transport fails.
    pub async fn request(method: String, path: String, headers: Vec<RouteHeader>, body: Option<Vec<u8>>, expected_base: Option<String>) -> Result<RouteAnswer, String> {
        let method = route_method(&method)?;
        let path = route_path(&path)?.to_owned();
        let server = crate::sync::hub().ok_or("not connected")?;
        if expected_base.as_deref().is_some_and(|base| base != server.base) {
            return Err("The native connection changed before the request was sent".into());
        }
        send_route(server, method, path, forwarded_headers(headers), body).await
    }

    /// Opens a streamed GET of `path` on the connected OpenChamber server (an
    /// event stream, whose body `request` would wait on forever) and returns
    /// the stream's id for `readStream` and `closeStream`. Of `headers` the
    /// same go as for `request`, with the connection's credential. The stream
    /// has no overall deadline; 75 seconds without a byte, longer than any
    /// heartbeat the server sends, ends it as `error`. Rejects before
    /// `Data.connect`, for a path that is not one, and on the web, where the
    /// browser streams.
    pub fn open_stream(path: String, headers: Vec<RouteHeader>, expected_base: Option<String>) -> Result<u32, String> {
        let path = route_path(&path)?.to_owned();
        let server = crate::sync::hub().ok_or("not connected")?;
        if expected_base.as_deref().is_some_and(|base| base != server.base) {
            return Err("The native connection changed before the stream was opened".into());
        }
        open_route_stream(server, path, forwarded_headers(headers))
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

#[cfg(not(target_arch = "wasm32"))]
fn open_route_stream(server: Server, path: String, headers: Vec<(String, String)>) -> Result<u32, String> {
    super::stream::open(server, path, headers)
}

#[cfg(target_arch = "wasm32")]
fn open_route_stream(_server: Server, _path: String, _headers: Vec<(String, String)>) -> Result<u32, String> {
    Err("On the web the browser streams OpenChamber routes itself".into())
}

#[cfg(not(target_arch = "wasm32"))]
async fn read_route_stream(id: u32) -> Vec<RouteStreamEvent> {
    super::stream::read(id).await
}

#[cfg(target_arch = "wasm32")]
async fn read_route_stream(_id: u32) -> Vec<RouteStreamEvent> {
    Vec::new()
}

#[cfg(not(target_arch = "wasm32"))]
fn close_route_stream(id: u32) {
    super::stream::close(id);
}

#[cfg(target_arch = "wasm32")]
fn close_route_stream(_id: u32) {}

#[cfg(not(target_arch = "wasm32"))]
async fn send_route(server: Server, method: &'static str, path: String, headers: Vec<(String, String)>, body: Option<Vec<u8>>) -> Result<RouteAnswer, String> {
    crate::sync::off_thread(move || forward(&server, method, &path, &headers, body.as_deref())).await?
}

/// In a page the browser's own `fetch`: opencode-kit's blocking client there
/// holds the page while the request is out and refuses message pages and
/// file reads.
#[cfg(target_arch = "wasm32")]
async fn send_route(server: Server, method: &'static str, path: String, headers: Vec<(String, String)>, body: Option<Vec<u8>>) -> Result<RouteAnswer, String> {
    let url = format!("{}{path}", server.base);
    let answer = crate::sync::page_fetch::send(&server, method, &url, &headers, body.as_deref(), TIMEOUT, BODY_LIMIT).await?;
    Ok(answer_of(ForwardedAnswer { status: answer.status, headers: answer.headers, body: answer.body }))
}

#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn forward(server: &Server, method: &str, path: &str, headers: &[(String, String)], body: Option<&[u8]>) -> Result<RouteAnswer, String> {
    let headers: Vec<(&str, &str)> = headers.iter().map(|(name, value)| (name.as_str(), value.as_str())).collect();
    let answer = server.forward(method, path, &headers, body, TIMEOUT, BODY_LIMIT).map_err(|error| error.to_string())?;
    Ok(answer_of(answer))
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
