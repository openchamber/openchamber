//! Requests after a pause, over a connection that lives, died silently or was closed.

use std::io::{Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::sync::{Arc, Mutex, mpsc, atomic::{AtomicBool, Ordering}};
use std::time::{Duration, Instant};

use opencode_kit::client::Server;

const PAUSE: Duration = Duration::from_millis(4300);

/// What each connection was sent, and those that no longer answer.
#[derive(Clone, Default)]
struct Peer {
    seen: Arc<Mutex<Vec<Vec<String>>>>,
    open: Arc<Mutex<Vec<(TcpStream, Arc<AtomicBool>)>>>,
}

impl Peer {
    /// A connection and an answer each take `link`; `/api/slow` takes 3 s.
    fn new(link: Duration) -> (Self, Server) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let server = Server::anonymous(&format!("http://{}", listener.local_addr().unwrap())).with_authorization("Bearer secret")
            .with_request_headers(vec![("X-Door".into(), "key".into())]);
        let peer = Self::default();
        let held = peer.clone();
        std::thread::spawn(move || for socket in listener.incoming().flatten() {
            let mute = Arc::new(AtomicBool::new(false));
            held.open.lock().unwrap().push((socket.try_clone().unwrap(), mute.clone()));
            let mut seen = held.seen.lock().unwrap();
            let number = seen.len();
            seen.push(Vec::new());
            let peer = held.clone();
            std::thread::spawn(move || peer.serve(socket, number, link, &mute));
        });
        (peer, server)
    }

    fn serve(&self, mut socket: TcpStream, number: usize, link: Duration, mute: &AtomicBool) {
        std::thread::sleep(link);
        let mut answers = socket.try_clone().unwrap();
        let (arrived, requests) = mpsc::channel::<(Instant, String)>();
        // Each request is answered one round trip after it came, also when several came in one breath.
        std::thread::spawn(move || for (at, line) in requests {
            std::thread::sleep((at + link).saturating_duration_since(Instant::now()));
            if line.contains("/api/slow") { std::thread::sleep(Duration::from_secs(3)) }
            let body = if line == "get /health" { r#"{"serverId":"mine"}"# } else { "{}" };
            if answers.write_all(crate::server_identity_tests::json(body).as_bytes()).is_err() { return }
        });
        let (mut request, mut byte) = (Vec::new(), [0u8; 1]);
        while socket.read(&mut byte).is_ok_and(|read| read == 1) {
            request.push(byte[0]);
            if !request.ends_with(b"\r\n\r\n") { continue }
            let text = String::from_utf8(std::mem::take(&mut request)).unwrap().to_ascii_lowercase();
            let length = text.lines().find_map(|line| line.strip_prefix("content-length: ")).map_or(0, |length| length.parse().unwrap());
            socket.read_exact(&mut vec![0; length]).unwrap();
            let line = text.lines().next().unwrap().replace(" http/1.1", "");
            self.seen.lock().unwrap()[number].push(line.clone());
            if line.starts_with("connect ") {
                socket.write_all(b"HTTP/1.1 200 OK\r\n\r\n").unwrap();
                continue;
            }
            assert_eq!(text.contains("bearer secret"), line != "get /health", "{text}");
            if !mute.load(Ordering::Acquire) { let _ = arrived.send((Instant::now(), line)); }
        }
    }

    /// The connections made so far take what they are sent and answer nothing.
    fn drop_silently(&self) {
        for (_, mute) in self.open.lock().unwrap().iter() { mute.store(true, Ordering::Release) }
    }

    fn seen(&self) -> Vec<Vec<String>> {
        self.seen.lock().unwrap().clone()
    }
}

fn post(server: &Server) {
    server.write("POST", "/api/send", Some(serde_json::json!({ "text": "hello" }))).unwrap();
}

#[test]
fn a_live_connection_is_used_after_a_pause() {
    let (peer, server) = Peer::new(Duration::ZERO);
    server.get("/api/a").unwrap();
    server.get("/api/b").unwrap();
    std::thread::sleep(PAUSE);
    server.get("/api/c").unwrap();
    std::thread::sleep(PAUSE);
    post(&server);
    assert_eq!(peer.seen(), [["get /api/a", "get /api/b", "get /health", "get /api/c", "get /health", "post /api/send"]]);
}

#[test]
fn a_click_on_a_silently_dropped_connection_succeeds_and_sends_once() {
    for sends in [false, true] {
        let (peer, server) = Peer::new(Duration::ZERO);
        std::thread::scope(|scope| for _ in 0..3 { scope.spawn(|| server.get("/api/slow").unwrap()); });
        assert_eq!(peer.seen().len(), 3);
        peer.drop_silently();
        std::thread::sleep(PAUSE);
        let began = Instant::now();
        if sends { post(&server) } else { drop(server.get("/api/b").unwrap()) }
        let took = began.elapsed();
        assert!(took < Duration::from_millis(3000), "{took:?}");
        let seen = peer.seen();
        assert_eq!(seen.len(), 4, "the other dead ones are not tried: {seen:?}");
        assert_eq!(seen[3], [if sends { "post /api/send" } else { "get /api/b" }]);
        assert!(!seen[..3].iter().flatten().any(|line| line.starts_with("post")), "{seen:?}");
    }
}

#[test]
fn a_slow_answer_is_waited_for_and_a_closed_connection_is_replaced() {
    let (peer, server) = Peer::new(Duration::ZERO);
    server.get("/api/a").unwrap();
    std::thread::sleep(PAUSE);
    server.get("/api/slow").unwrap();
    assert_eq!(peer.seen(), [["get /api/a", "get /health", "get /api/slow"]]);
    peer.open.lock().unwrap()[0].0.shutdown(Shutdown::Both).unwrap();
    std::thread::sleep(PAUSE);
    let began = Instant::now();
    post(&server);
    assert!(began.elapsed() < Duration::from_secs(1));
    assert_eq!(peer.seen()[1], ["post /api/send"]);
}

/// The proxy's variables belong to the whole process, so the requests come from another one.
#[test]
fn only_the_server_behind_a_proxy_is_asked() {
    if std::env::var_os("IDLE_REUSE_PROXIED").is_some() {
        let server = Server::anonymous("http://server.test").with_authorization("Bearer secret");
        server.get("/api/a").unwrap();
        std::thread::sleep(PAUSE);
        server.get("/api/b").unwrap();
        return;
    }
    let (peer, server) = Peer::new(Duration::ZERO);
    let mut requests = std::process::Command::new(std::env::current_exe().unwrap());
    requests.args(["--exact", "idle_reuse_tests::only_the_server_behind_a_proxy_is_asked"]).env("IDLE_REUSE_PROXIED", "1");
    for name in ["ALL_PROXY", "all_proxy", "HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy"] { requests.env_remove(name); }
    let done = requests.env("HTTP_PROXY", &server.base).output().unwrap();
    assert!(done.status.success(), "{}", String::from_utf8_lossy(&done.stdout));
    assert_eq!(peer.seen(), [["connect server.test:80", "get /api/a", "get /health", "get /api/b"]]);
}

/// Prints how long a request takes after a pause when a round trip is 150 ms.
#[test]
#[ignore = "a measurement"]
fn what_a_request_takes_after_a_pause() {
    for (sends, id) in [(false, ""), (true, ""), (false, "mine"), (true, "mine")] {
        let (peer, server) = Peer::new(Duration::from_millis(150));
        let server = server.expecting(id);
        server.get("/api/a").unwrap();
        for pause in [0, 5, 20, 50, 60] {
            std::thread::sleep(Duration::from_secs(pause));
            let began = Instant::now();
            if sends { post(&server) } else { drop(server.get("/api/b").unwrap()) }
            println!("MEASURED {} expecting {id:?} after {pause} s: {} ms", if sends { "POST" } else { "GET" }, began.elapsed().as_millis());
        }
        println!("MEASURED {} connections", peer.seen().len());
    }
}
