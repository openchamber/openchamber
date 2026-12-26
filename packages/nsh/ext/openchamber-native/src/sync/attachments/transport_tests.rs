use super::*;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::time::Duration;

const DIRECTORY: &str = "/nodes/0123456789ab/work";
const SCOPE: &str = "location%5Bdirectory%5D=%2Fnodes%2F0123456789ab%2Fwork";
const BYTES: &[u8] = &[0, 127, 255, 17];

#[test]
fn default_wasm_fetch_policy_refuses_attachment_routes() {
    use nsh_core::access::{Access, Capabilities};
    let manifest: serde_json::Value = serde_json::from_str(include_str!("../../../../../nsh.json")).unwrap();
    let access = Access {
        declared: Capabilities::from_json(&manifest["capabilities"]).unwrap(),
        granted: None,
    };
    let server = Server::anonymous("https://paired.example");
    let scope = upload_scope(DIRECTORY).unwrap();
    let info = serde_json::json!({"paths":{"tmp":"/node/tmp"}});
    assert!(access.allows_http("GET", "https://paired.example/health"));
    assert!(!access.allows_http("GET", &format!("{}/api/info?{scope}", server.base)));
    assert!(!access.allows_http("POST", &write_url(&server, &info, &scope, "report.zip").unwrap()));
}

fn request(stream: &TcpStream) -> (String, String, Vec<u8>) {
    let (line, auth, _, body) = request_with_door(stream);
    (line, auth, body)
}

fn request_with_door(stream: &TcpStream) -> (String, String, String, Vec<u8>) {
    let mut reader = BufReader::new(stream);
    let mut line = String::new();
    reader.read_line(&mut line).unwrap();
    let mut auth = String::new();
    let mut door = String::new();
    let mut length = 0;
    loop {
        let mut header = String::new();
        reader.read_line(&mut header).unwrap();
        if header.trim().is_empty() {
            break;
        }
        let (key, value) = header.split_once(':').unwrap();
        if key.eq_ignore_ascii_case("authorization") {
            auth = value.trim().into();
        }
        if key.eq_ignore_ascii_case("x-door") {
            door = value.trim().into();
        }
        if key.eq_ignore_ascii_case("content-length") {
            length = value.trim().parse().unwrap();
        }
    }
    let mut body = vec![0; length];
    reader.read_exact(&mut body).unwrap();
    (line, auth, door, body)
}

fn reply(mut stream: TcpStream, json: &str) {
    let _ = write!(
        stream,
        "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
        json.len(),
        json
    );
}

#[test]
fn binary_attachment_uses_the_session_nodes_tmp_and_authenticated_bytes() {
    let hub = TcpListener::bind("127.0.0.1:0").unwrap();
    let server = Server::anonymous(&format!("http://{}", hub.local_addr().unwrap())).with_password("fixture")
        .with_request_headers(vec![("X-Door".into(), "open".into())]);
    let expected = server.auth_header().unwrap().to_owned();
    let worker = std::thread::spawn(move || {
        let (info, _) = hub.accept().unwrap();
        let (get, auth, info_door, _) = request_with_door(&info);
        let tmp = if get.contains(SCOPE) { "/node/tmp" } else { "/hub/tmp" };
        reply(info, &format!(r#"{{"paths":{{"tmp":"{tmp}"}}}}"#));
        let (write, _) = hub.accept().unwrap();
        let (post, write_auth, write_door, body) = request_with_door(&write);
        reply(write, r#"{"data":{"path":"/node/tmp/receipt.zip"}}"#);
        assert_eq!(auth, expected);
        assert_eq!(write_auth, expected);
        assert_eq!([info_door, write_door], ["open", "open"]);
        assert!(
            get.starts_with(&format!("GET /api/info?{SCOPE} ")),
            "unscoped temp lookup: {get}"
        );
        assert!(post.starts_with("POST /api/experimental/fs/write?"));
        assert!(post.contains(SCOPE) && post.contains("path=%2Fnode%2Ftmp%2Fuploads%2F"));
        assert_eq!(body, BYTES);
    });
    let path = upload_native(
        &server,
        &upload_scope(DIRECTORY).unwrap(),
        "report.zip",
        BYTES,
        Duration::from_secs(3),
    )
    .unwrap();
    worker.join().unwrap();
    assert_eq!(path, "/node/tmp/receipt.zip");
}

#[test]
fn stalled_binary_upload_returns_an_error_before_the_hub_replies() {
    let hub = TcpListener::bind("127.0.0.1:0").unwrap();
    let server = Server::anonymous(&format!("http://{}", hub.local_addr().unwrap()));
    let (finished, pending) = std::sync::mpsc::channel::<()>();
    let worker = std::thread::spawn(move || {
        let (info, _) = hub.accept().unwrap();
        request(&info);
        reply(info, r#"{"paths":{"tmp":"/tmp"}}"#);
        let (write, _) = hub.accept().unwrap();
        request(&write);
        let timed_out = pending.recv_timeout(Duration::from_secs(2)).is_ok();
        reply(write, r#"{"data":{"path":"/tmp/late.zip"}}"#);
        timed_out
    });
    let result = upload_native(
        &server,
        &upload_scope(DIRECTORY).unwrap(),
        "report.zip",
        BYTES,
        Duration::from_millis(250),
    );
    let _ = finished.send(());
    assert!(
        worker.join().unwrap() && result.is_err(),
        "stalled upload accepted a late receipt"
    );
}

#[test]
fn an_attachment_goes_only_to_the_server_the_window_is_signed_in_to() {
    use crate::server_identity_tests::{Stub, json, mine};
    let hub = Stub::new(|request| if request.contains("/api/info") { json(r#"{"paths":{"tmp":"/tmp"}}"#) } else { mine(request) });
    let server = Server::anonymous(&hub.url()).with_password("fixture").expecting("mine");
    let _ = upload_native(&server, &upload_scope(DIRECTORY).unwrap(), "report.zip", BYTES, Duration::from_secs(3));
    let asked = hub.seen().iter().filter(|request| *request == "get /health").count();
    assert_eq!(asked, 2, "{:?}", hub.seen());
}
