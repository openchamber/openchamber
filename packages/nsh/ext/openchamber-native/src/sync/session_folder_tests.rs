//! A server that, like OpenChamber for an isolated space, finds a session only by its folder.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::json;

use super::workspace::{DirectorySessions, SessionsByDirectory, Workspace};
use super::*;

const FOLDER: &str = "/spaces/one/my work";
const NAMED: &str = "%2Fspaces%2Fone%2Fmy%20work";
const HOST: &str = "/host/project";

#[derive(Clone, Debug)]
struct Asked {
    route: String,
    folder: Option<String>,
    door: bool,
    body: String,
}

type Log = Arc<Mutex<Vec<Asked>>>;

fn read_request(stream: &mut TcpStream) -> Asked {
    let mut bytes = Vec::new();
    let mut part = [0; 4096];
    loop {
        let text = String::from_utf8_lossy(&bytes).into_owned();
        if let Some(end) = text.find("\r\n\r\n") {
            let value = |name: &str| text[..end].lines().find_map(|line| {
                let (key, value) = line.split_once(':')?;
                key.eq_ignore_ascii_case(name).then(|| value.trim().to_owned())
            });
            let length = value("content-length").and_then(|length| length.parse().ok()).unwrap_or(0);
            if bytes.len() >= end + 4 + length {
                let mut line = text.lines().next().unwrap_or_default().split(' ');
                let route = format!("{} {}", line.next().unwrap_or_default(), line.next().unwrap_or_default());
                return Asked { route, folder: value("x-opencode-directory"), door: value("x-door").is_some(), body: text[end + 4..].to_owned() };
            }
        }
        match stream.read(&mut part) {
            Ok(read) if read > 0 => bytes.extend_from_slice(&part[..read]),
            _ => return Asked { route: String::new(), folder: None, door: false, body: String::new() },
        }
    }
}

fn answer(asked: &Asked) -> (u16, Value) {
    let (method, path) = asked.route.split_once(' ').unwrap_or_default();
    let path = path.split('?').next().unwrap_or_default();
    if path.starts_with("/api/session/") && asked.folder.as_deref() != Some(NAMED) {
        return (404, json!({"_tag": "SessionNotFoundError", "message": "Session not found"}));
    }
    let session = path.split('/').nth(3).unwrap_or_default();
    let data = match (method, path.rsplit('/').next().unwrap_or_default()) {
        ("GET", "message") if asked.route.contains("cursor=") => json!([]),
        ("GET", "message") => json!([{"id": "msg_1", "type": "user", "text": "hi", "time": {"created": 1}}]),
        ("GET", "permission") if session == "inside" => json!([{"id": "per_1", "sessionID": session, "action": "bash"}]),
        ("GET", "permission" | "inbox" | "session") => json!([]),
        ("POST", "prompt") => json!({"id": serde_json::from_str::<Value>(&asked.body).unwrap_or_default()["id"].as_str().unwrap_or("msg_2")}),
        _ => json!({"id": session, "title": "", "location": {"directory": FOLDER}, "time": {"created": 1, "updated": 1}}),
    };
    (200, json!({"data": data}))
}

fn serve() -> (Server, Log) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let log = Log::default();
    let seen = log.clone();
    std::thread::spawn(move || for stream in listener.incoming() {
        let Ok(mut stream) = stream else { return };
        let asked = read_request(&mut stream);
        let (status, body) = answer(&asked);
        if !asked.route.is_empty() { seen.lock().unwrap().push(asked); }
        let body = body.to_string();
        let _ = write!(stream, "HTTP/1.1 {status} Answer\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}", body.len());
    });
    (Server::anonymous(&base).with_request_headers(vec![("X-Door".into(), "open".into())]), log)
}

/// Runs `check` as the engine's own tasks run, until it ends.
fn play<F: Future<Output = ()> + 'static>(check: impl Fn(Log) -> F + Copy + Send + Sync + 'static) {
    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
    core.set_task_runtime(runtime.handle().clone());
    let done = Arc::new(AtomicBool::new(false));
    let ended = done.clone();
    let mut registry = Registry::new();
    registry.setup(move || {
        let (server, log) = serve();
        STORE.with_borrow_mut(|store| *store = Some(Store::new(server, HOST.into())));
        update_status(|status| status.state = "open".into());
        let ended = ended.clone();
        nsh_core::prelude::spawn(async move {
            check(log).await;
            ended.store(true, Ordering::Relaxed);
        });
    });
    core.set_components(registry);
    let deadline = std::time::Instant::now() + Duration::from_secs(20);
    while !done.load(Ordering::Relaxed) {
        assert!(std::time::Instant::now() < deadline, "the check did not end");
        core.run_component_tasks();
        std::thread::sleep(Duration::from_millis(2));
    }
    STORE.with_borrow_mut(|store| *store = None);
}

async fn until(what: &str, log: &Log, ready: impl Fn() -> bool) {
    for _ in 0..500 {
        if ready() { return; }
        timer(Duration::from_millis(10)).await;
    }
    panic!("{what}; asked: {:#?}", log.lock().unwrap());
}

fn asked(log: &Log, route: &str) -> bool {
    log.lock().unwrap().iter().any(|asked| asked.route == route || asked.route.starts_with(&format!("{route}?")))
}

fn loaded() -> bool {
    let open = window_global::<OpenTranscript>().get_untracked();
    open.loaded && !open.failed && !open.missing
}

fn known(session: &str) {
    with_store(|store| store.directories.insert(session.into(), FOLDER.into()));
}

/// The lists arrive with the session in its folder.
fn list_inside() {
    let row = SessionRow { id: "inside".into(), directory: FOLDER.into(), ..SessionRow::default() };
    shared::<SessionsByDirectory>().set(SessionsByDirectory {
        entries: vec![DirectorySessions { directory: FOLDER.into(), items: vec![row], cursor: None }],
    });
}

#[test]
fn every_request_about_a_session_names_its_folder() {
    play(|log| async move {
        for session in ["inside", "beside", "ahead"] { known(session); }
        open("inside".into());
        until("the chat did not load", &log, loaded).await;
        until("no permission came", &log, || permissions::asks(permissions::Slot::Open).get_untracked().items.len() == 1).await;
        until("the inbox was not read", &log, || asked(&log, "GET /api/session/inside/inbox")).await;
        until("the revert was not read", &log, || with_store(|store| store.chat.revert_checked) == Some(true)).await;

        with_store(|store| store.chat.paging.older_cursor = Some("older".into()));
        load_older_history("inside".into()).await.unwrap();
        Data::prompt("inside".into(), "go".into(), Vec::new(), Some("build".into()), None, None, Some(vec!["note".into()])).await.unwrap();
        Data::abort("inside".into()).await.unwrap();
        permissions::respond("inside".into(), "per_1".into(), "once".into(), None).await.unwrap();

        follow_side(Place::Panel, "beside".into());
        until("the side chat did not load", &log, || with_store(|store| store.chat.side(Place::Panel).is_some_and(|side| side.history_ready)) == Some(true)).await;
        with_store(|store| store.chat.side_mut(Place::Panel).unwrap().older_cursor = Some("older".into()));
        load_older_side_history(Place::Panel, "beside".into()).await.unwrap();
        refresh_side_revert(Place::Panel);
        until("the side revert was not read", &log, || asked(&log, "GET /api/session/beside")).await;
        read_ahead::read("ahead".into()).await;
        Workspace::load_children(vec!["inside".into()]).await.unwrap();

        for route in [
            "GET /api/session/inside", "GET /api/session/inside/message", "GET /api/session/inside/permission", "GET /api/session/inside/inbox",
            "POST /api/session/inside/synthetic", "POST /api/session/inside/agent", "POST /api/session/inside/prompt",
            "POST /api/session/inside/interrupt", "POST /api/session/inside/permission/per_1/reply",
            "GET /api/session/beside", "GET /api/session/beside/message", "GET /api/session/beside/permission",
            "GET /api/session/ahead", "GET /api/session/ahead/message",
        ] {
            assert!(asked(&log, route), "{route} was not sent: {:#?}", log.lock().unwrap());
        }
        let log = log.lock().unwrap();
        assert_eq!(log.iter().filter(|asked| asked.route.contains("cursor=older")).count(), 2, "{log:#?}");
        assert!(log.iter().any(|asked| asked.route.contains("parentID=inside")), "{log:#?}");
        for asked in log.iter().filter(|asked| asked.route.contains("/api/session/") || asked.route.contains("parentID=inside")) {
            assert_eq!(asked.folder.as_deref(), Some(NAMED), "{}", asked.route);
            assert!(asked.door, "{} lost the headers of the connection", asked.route);
        }
        let sent = with_store(|store| store.server.request_headers().len());
        assert_eq!(sent, Some(1), "the folder stays with the request");
    });
}

#[test]
fn a_chat_whose_folder_comes_late_loads_then_and_names_no_other_before() {
    play(|log| async move {
        open("inside".into());
        until("the chat was not found missing", &log, || window_global::<OpenTranscript>().get_untracked().missing).await;
        assert!(log.lock().unwrap().iter().all(|asked| asked.folder.is_none()), "{:#?}", log.lock().unwrap());

        list_inside();
        session_folders_listed();
        until("the chat did not load", &log, loaded).await;
    });
}

#[test]
fn a_side_chat_whose_folder_comes_late_loads_then() {
    play(|log| async move {
        let side = |ready: fn(&Side) -> bool| with_store(|store| store.chat.side(Place::Panel).is_some_and(ready)) == Some(true);
        follow_side(Place::Panel, "inside".into());
        until("the side chat was not found missing", &log, || side(|side| side.missing)).await;
        assert!(log.lock().unwrap().iter().all(|asked| asked.folder.is_none()), "{:#?}", log.lock().unwrap());

        list_inside();
        session_folders_listed();
        until("the side chat did not load", &log, || side(|side| side.history_ready && !side.missing)).await;
        until("no permission came", &log, || permissions::asks(permissions::Slot::Side(Place::Panel)).get_untracked().items.len() == 1).await;
    });
}

#[test]
fn a_moved_chat_is_asked_for_where_it_is_now() {
    play(|_| async move {
        with_store(|store| store.directories.insert("inside".into(), HOST.into()));
        assert_eq!(session_folder("inside").as_deref(), Some(HOST));
        list_inside();
        assert_eq!(session_folder("inside").as_deref(), Some(FOLDER));
        assert_eq!(session_folder("elsewhere"), None);
    });
}
