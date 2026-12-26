//! What goes to an address another server took since the user signed in there.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}};
use std::time::{Duration, Instant};

use opencode_kit::client::{Incoming, PreviewAbort, Server};

/// A server and the requests it got: their lines but for `Host`, `User-Agent`, `Accept*` and `Content-*`.
pub(crate) struct Stub {
    pub address: String,
    seen: Arc<Mutex<Vec<String>>>,
    stop: Arc<AtomicBool>,
    open: Arc<Mutex<Vec<TcpStream>>>,
    thread: Option<std::thread::JoinHandle<()>>,
}

type Answer = fn(&str) -> String;

impl Stub {
    pub(crate) fn new(answer: Answer) -> Self {
        Self::at("127.0.0.1:0", Duration::ZERO, answer)
    }

    fn at(address: &str, link: Duration, answer: Answer) -> Self {
        // A port given back can be held for a moment by another test: by a connection that got it, or a process being started.
        let until = Instant::now() + Duration::from_secs(10);
        let listener = loop {
            match TcpListener::bind(address) {
                Err(error) if error.kind() == std::io::ErrorKind::AddrInUse && Instant::now() < until => std::thread::sleep(Duration::from_millis(10)),
                bound => break bound.unwrap(),
            }
        };
        let address = listener.local_addr().unwrap().to_string();
        let (seen, stop, open): (Arc<Mutex<Vec<_>>>, Arc<AtomicBool>, Arc<Mutex<Vec<TcpStream>>>) = Default::default();
        let (log, stopped, held) = (seen.clone(), stop.clone(), open.clone());
        let thread = std::thread::spawn(move || {
            for socket in listener.incoming().flatten() {
                if stopped.load(Ordering::Acquire) { return }
                socket.set_nodelay(true).unwrap();
                held.lock().unwrap().push(socket.try_clone().unwrap());
                let log = log.clone();
                std::thread::spawn(move || serve(socket, link, answer, &log));
            }
        });
        Self { address, seen, stop, open, thread: Some(thread) }
    }

    pub(crate) fn url(&self) -> String {
        format!("http://{}", self.address)
    }

    pub(crate) fn seen(&self) -> Vec<String> {
        self.seen.lock().unwrap().clone()
    }

    fn connections(&self) -> usize {
        self.open.lock().unwrap().len()
    }
}

/// It gives its port back, so another one can take it.
impl Drop for Stub {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        let _ = TcpStream::connect(&self.address);
        let _ = self.thread.take().unwrap().join();
        for socket in self.open.lock().unwrap().iter() {
            let _ = socket.shutdown(std::net::Shutdown::Both);
        }
    }
}

/// A connection and an answer each take `link`, a round trip.
fn serve(mut socket: TcpStream, link: Duration, answer: Answer, log: &Mutex<Vec<String>>) {
    std::thread::sleep(link);
    let (mut request, mut byte) = (Vec::new(), [0u8; 1]);
    while socket.read(&mut byte).is_ok_and(|read| read == 1) {
        request.push(byte[0]);
        if !request.ends_with(b"\r\n\r\n") { continue }
        let text = String::from_utf8(std::mem::take(&mut request)).unwrap();
        let lines: Vec<_> = text.lines().map(str::to_ascii_lowercase)
            .filter(|line| !line.is_empty() && !["host:", "user-agent:", "accept", "content-"].iter().any(|name| line.starts_with(name))).collect();
        let request = lines.join("|").replace(" http/1.1", "");
        let reply = answer(&request);
        log.lock().unwrap().push(request);
        std::thread::sleep(link);
        if socket.write_all(reply.as_bytes()).is_err() || reply.to_ascii_lowercase().contains("connection: close") { break }
    }
    // The stub holds the socket too, so dropping this one closes nothing.
    let _ = socket.shutdown(std::net::Shutdown::Both);
}

pub(crate) fn json(body: &str) -> String {
    format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}", body.len())
}

fn named(id: &str, request: &str) -> String {
    json(&if request.contains("/health") { format!(r#"{{"serverId":"{id}","isOpenCodeReady":true}}"#) } else { "{}".into() })
}

pub(crate) fn mine(request: &str) -> String { named("mine", request) }
pub(crate) fn other(request: &str) -> String { named("other", request) }

fn client(url: &str, id: &str) -> Server {
    Server::anonymous(url).with_authorization("Bearer secret").with_request_headers(vec![("X-Door".into(), "key".into())]).expecting(id)
}

const SENT: &str = "|authorization: bearer secret|x-door: key";

#[test]
fn a_server_that_took_the_port_gets_nothing_and_the_right_one_is_used_again() {
    let first = Stub::new(mine);
    let address = first.address.clone();
    let server = client(&first.url(), "mine");
    server.get("/api/a").unwrap();
    server.get("/api/b").unwrap();
    assert_eq!(first.seen(), ["get /health".to_owned(), format!("get /api/a{SENT}"), format!("get /api/b{SENT}")], "one question for each connection");
    drop(first);

    let second = Stub::at(&address, Duration::ZERO, other);
    for refused in [server.get("/api/c").map(drop), server.write("POST", "/api/d", Some(serde_json::json!({ "text": "private" }))).map(drop)] {
        let refused = refused.unwrap_err();
        assert!(refused.is_another_server() && refused.failed_for_sure() && !refused.transient(), "{refused:?}");
        assert_eq!(refused.status(), Some(401));
    }
    assert_eq!(second.seen(), ["get /health", "get /health"]);
    drop(second);

    let _back = Stub::at(&address, Duration::ZERO, mine);
    server.get("/api/e").unwrap();
}

#[test]
fn every_kind_of_connection_asks_first() {
    let stub = Stub::new(other);
    let server = client(&stub.url(), "mine");
    assert!(!server.forward_stream("/api/openchamber/events", &[], Duration::from_secs(5), &PreviewAbort::new(), |_| true, |_| true));
    assert!(!server.preview_stream("GET", "/api/fs/read/a", None, 100, &PreviewAbort::new(), |_| true, |_| true));
    assert!(server.upload("/work", "a.txt", &mut &b"private"[..], 7, &mut |_| true).is_err());
    let (requests, writes, inbox) = opencode_kit::client::connect(server.clone(), Arc::new(|| {}));
    let down = loop {
        if let Incoming::StreamDown(error) = inbox.recv_timeout(Duration::from_secs(5)).unwrap() { break error }
    };
    assert!(down.is_another_server() && down.to_string().contains("401"), "{down}");
    opencode_kit::client::verify_streams();
    std::thread::sleep(Duration::from_millis(500));
    drop((requests, writes));
    let seen = stub.seen();
    assert!(seen.len() >= 5 && seen.iter().all(|request| request == "get /health"), "{seen:?}");
}

#[test]
fn only_a_server_that_named_itself_when_the_window_connected_is_asked() {
    for (id, cookie) in [("", false), ("mine", true)] {
        let stub = Stub::new(other);
        let mut server = Server::anonymous(&stub.url()).with_authorization("Bearer secret");
        if cookie { server = server.with_request_headers(vec![("Cookie".into(), "door=key".into())]) }
        server.expecting(id).get("/api/a").unwrap();
        assert_eq!(stub.seen().len(), 1);
    }
}

#[test]
fn it_is_asked_under_its_own_path_and_through_the_door() {
    let stub = Stub::new(|request| if request.contains("x-door: key") { mine(request) } else { "HTTP/1.1 403 No\r\nContent-Length: 0\r\n\r\n".into() });
    client(&format!("{}/app/", stub.url()), "mine").get("/api/a").unwrap();
    assert_eq!(stub.seen(), ["get /app/health".to_owned(), "get /app/health|x-door: key".into(), format!("get /app/api/a{SENT}")]);
    assert_eq!(stub.connections(), 1);
}

#[test]
fn a_saved_host_name_is_used_for_the_question_too() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let asked = std::thread::spawn(move || {
        let (mut socket, _) = listener.accept().unwrap();
        let (mut text, mut buffer) = (String::new(), [0u8; 4096]);
        while !text.contains("\r\n\r\n") {
            let read = socket.read(&mut buffer).unwrap();
            text.push_str(std::str::from_utf8(&buffer[..read]).unwrap());
        }
        text.to_ascii_lowercase()
    });
    let server = Server::anonymous(&url).with_request_headers(vec![("Host".into(), "box.test".into())]).expecting("mine");
    assert!(server.get_within("/api/a", Duration::from_secs(2)).is_err());
    let asked = asked.join().unwrap();
    assert!(asked.contains("host: box.test\r\n") && asked.matches("host:").count() == 1, "{asked}");
}

#[test]
fn a_new_id_the_user_asked_for_is_expected_by_every_clone() {
    let stub = Stub::new(other);
    let server = client(&stub.url(), "mine");
    let clone = server.clone();
    assert!(clone.get("/api/a").is_err());
    server.renamed("other");
    clone.get("/api/a").unwrap();
}

#[test]
fn the_id_is_read_from_every_kind_of_answer() {
    let chunked: Answer = |request| if request.contains("/health") {
        "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\n{\"ser\r\ne\r\nverId\":\"mine\"}\r\n0\r\n\r\n".into()
    } else { json("{}") };
    let closing: Answer = |request| if request.contains("/health") { "HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n{\"serverId\":\"mine\"}".into() } else { json("{}") };
    let long: Answer = |request| if request.contains("/health") { json(&format!(r#"{{"filler":"{}","serverId":"mine"}}"#, "x".repeat(40_000))) } else { json("{}") };
    let interim: Answer = |request| if request.contains("/health") { format!("HTTP/1.1 103 Early Hints\r\n\r\n{}", mine(request)) } else { json("{}") };
    for (answer, connections) in [(chunked, 1), (closing, 2), (long, 1), (interim, 1)] {
        let stub = Stub::new(answer);
        client(&stub.url(), "mine").get("/api/a").unwrap();
        assert_eq!((stub.seen().len(), stub.connections()), (2, connections));
    }
}

#[test]
fn one_that_does_not_say_who_it_is_gets_nothing() {
    let starting: Answer = |_| "HTTP/1.1 503 Starting\r\nContent-Length: 0\r\n\r\n".into();
    let page: Answer = |_| "HTTP/1.1 200 OK\r\nContent-Length: 6\r\n\r\n<html>".into();
    let redirect: Answer = |_| "HTTP/1.1 302 Found\r\nLocation: /login\r\nContent-Length: 0\r\n\r\n".into();
    let cut: Answer = |_| "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: 90\r\n\r\n{\"serverId\":\"mine\"}".into();
    for answer in [starting, page, redirect, cut] {
        let stub = Stub::new(answer);
        let refused = client(&stub.url(), "mine").get("/api/a").unwrap_err();
        assert!(refused.status() == Some(503) && refused.transient() && !refused.is_another_server(), "{refused:?}");
        assert!(stub.seen().iter().all(|request| request.starts_with("get /health") && !request.contains("secret")), "{:?}", stub.seen());
    }
    let older = Stub::new(|_| json(r#"{"status":"ok"}"#));
    assert!(client(&older.url(), "mine").get("/api/a").unwrap_err().is_another_server());
    let silent = TcpListener::bind("127.0.0.1:0").unwrap();
    let began = Instant::now();
    let url = format!("http://{}", silent.local_addr().unwrap());
    assert!(client(&url, "mine").get_within("/api/a", Duration::from_millis(300)).is_err());
    assert!(began.elapsed() < Duration::from_secs(2));
}
