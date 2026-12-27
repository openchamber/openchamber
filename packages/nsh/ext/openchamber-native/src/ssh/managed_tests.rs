//! "Start it for me" and passwords against a stand-in ssh (`stand_ssh.py`) that runs the real scripts.

use std::{fs, os::unix::fs::PermissionsExt, path::{Path, PathBuf}, sync::MutexGuard, time::{Duration, Instant}};

use super::{DesktopSsh, SSH_PROGRAM, SSH_TURN, Value, connections, disconnect_inner, json, session};

/// Marks a shell would read.
const UI_PASSWORD: &str = r#"p'a"s $HOME `x`"#;

struct Box {
    id: &'static str,
    folder: PathBuf,
    _turn: MutexGuard<'static, ()>,
}

fn program(path: &Path, content: &str) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, content).unwrap();
    fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
}

impl Box {
    fn new(id: &'static str) -> Self {
        let turn = SSH_TURN.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let folder = std::env::temp_dir().join(format!("oc-box-{id}-{}", std::process::id()));
        fs::create_dir_all(folder.join("data")).unwrap();
        program(&folder.join("ssh"), include_str!("stand_ssh.py"));
        let home = folder.join("home");
        fs::create_dir_all(&home).unwrap();
        // The login shell must not find this computer's own programs.
        fs::write(home.join(".profile"), "PATH=$HOME/bin:/usr/bin:/bin\nif [ -e \"$STAND/broken\" ]; then rm \"$STAND/broken\"; exit 1; fi\n").unwrap();
        program(&home.join("bin/curl"), "#!/bin/sh\nprintf '%s\\n' \"$*\" >> \"$STAND/curls\"\nexec /usr/bin/curl \"$@\"\n");
        program(&home.join(".opencode/bin/opencode"), "#!/bin/sh\n");
        program(&home.join(".bun/bin/bun"), "#!/bin/sh\necho bun is broken >&2\nexit 1\n");
        program(&home.join(".nvm/versions/node/v22.0.0/bin/npm"), r#"#!/bin/sh
echo "$@" >> "$STAND/installs"
while [ -e "$STAND/hold" ]; do sleep 0.05; done
for spec; do :; done
mkdir -p "$4/bin"
sed "s/@VERSION@/${spec##*@}/" "$STAND/openchamber.py" > "$4/bin/openchamber"
chmod +x "$4/bin/openchamber"
"#);
        fs::write(folder.join("openchamber.py"), include_str!("stand_openchamber.py")).unwrap();
        *SSH_PROGRAM.lock().unwrap() = Some(folder.join("ssh").to_string_lossy().into_owned());
        Self { id, folder, _turn: turn }
    }

    fn enter(&self) -> impl Sized + use<> {
        let mut dirs = nsh_core::element::AppDirs::default();
        dirs.data_dir = Some(self.folder.join("data"));
        nsh_core::element::EngineContext::default().with(dirs).enter()
    }

    fn save(&self, more: Value) {
        let mut instance = json!({ "id": self.id, "sshCommand": "ssh box", "connectionTimeoutSec": 20 });
        instance.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        DesktopSsh::set_instances(json!({ "instances": [instance] }).to_string()).unwrap();
    }

    fn put(&self, name: &str, content: &str) {
        fs::write(self.folder.join(name), content).unwrap();
    }

    fn lines(&self, name: &str) -> Vec<String> {
        fs::read_to_string(self.folder.join(name)).unwrap_or_default().lines().map(str::to_owned).collect()
    }

    fn servers(&self) -> Vec<String> {
        let list = fs::read_dir(self.folder.join("home/servers")).into_iter().flatten().flatten();
        list.map(|entry| entry.path().file_stem().unwrap().to_string_lossy().into_owned()).collect()
    }

    fn status(&self) -> Value {
        serde_json::from_str::<Value>(&DesktopSsh::status(Some(self.id.into())).unwrap()).unwrap()[0].clone()
    }

    fn wait(&self, what: &str, done: impl Fn(&Value) -> bool) -> Value {
        let since = Instant::now();
        loop {
            let status = self.status();
            if done(&status) {
                return status;
            }
            assert!(since.elapsed() < Duration::from_secs(40), "waiting for {what}: {status}\n{}", self.log());
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    /// Connects; how that went.
    fn connect(&self) -> Value {
        DesktopSsh::connect(self.id.into()).unwrap();
        self.wait("the connect", |status| ["ready", "error"].contains(&status["phase"].as_str().unwrap()))
    }

    fn ready(&self) -> Value {
        let status = self.connect();
        assert_eq!(status["phase"], "ready", "{status}\n{}", self.log());
        status
    }

    fn log(&self) -> String {
        DesktopSsh::logs(self.id.into(), 1000).join("\n")
    }

    fn end(&self) {
        DesktopSsh::disconnect(self.id.into());
        session::closed(Some(self.id));
    }

    fn saved(&self, file: &str) -> Value {
        serde_json::from_str(&fs::read_to_string(self.folder.join("data").join(file)).unwrap()).unwrap()
    }
}

impl Drop for Box {
    fn drop(&mut self) {
        disconnect_inner(self.id);
        session::closed(Some(self.id));
        if let Ok(mut open) = connections().lock() {
            open.remove(self.id);
        }
        for port in self.servers() {
            let of = fs::read_to_string(self.folder.join(format!("home/servers/{port}.json"))).unwrap_or_default();
            if let Some(pid) = serde_json::from_str::<Value>(&of).ok().and_then(|of| of["pid"].as_u64()) {
                let _ = std::process::Command::new("kill").args(["-9", &pid.to_string()]).status();
            }
        }
        if let Ok(mut program) = SSH_PROGRAM.lock() {
            *program = None;
        }
        let _ = fs::remove_dir_all(&self.folder);
    }
}

fn secret(value: &str) -> Value {
    json!({ "enabled": true, "value": value, "store": "settings" })
}

fn free_port() -> u16 {
    std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port()
}

fn get(url: &str) -> String {
    use std::io::{Read, Write};
    let at = url.trim_start_matches("http://");
    let mut server = std::net::TcpStream::connect(at).unwrap();
    server.write_all(format!("GET /health HTTP/1.0\r\nHost: {at}\r\n\r\n").as_bytes()).unwrap();
    let mut answer = String::new();
    server.read_to_string(&mut answer).unwrap();
    answer
}

#[test]
fn a_machine_without_openchamber_gets_it_and_is_signed_in_to() {
    let stand = Box::new("fresh");
    let _engine = stand.enter();
    stand.put("password", "let me in");
    stand.save(json!({ "nickname": "My box", "auth": { "sshPassword": secret("let me in"), "openchamberPassword": secret(UI_PASSWORD) } }));
    let ready = stand.ready();
    assert_eq!((ready["detail"].clone(), ready["startedByUs"].clone()), (json!("SSH instance is ready"), json!(true)));
    assert!(get(ready["localUrl"].as_str().unwrap()).contains("server-1"));
    // bun comes first and fails, so npm installs the version this app has, once.
    let version = session::VERSION.as_str();
    assert_eq!(stand.lines("installs").len(), 1);
    assert!(stand.lines("installs")[0].ends_with(&format!("@openchamber/web@{version}")));
    assert_eq!(stand.lines("signins").len(), 1, "every command goes through the first sign-in");
    // The windows find the machine signed in, and at the same address the next time.
    let host = stand.saved("desktop-hosts.json")["hosts"][0].clone();
    assert_eq!((&host["id"], &host["label"], &host["clientToken"], &host["serverId"]), (&json!("fresh"), &json!("My box"), &json!("token-1"), &json!("server-1")));
    assert_eq!(stand.saved("desktop-ssh.json")["instances"][0]["localForward"]["preferredLocalPort"], ready["localPort"]);
    let log = stand.log();
    for phase in ["auth_check", "master_connecting", "remote_probe", "installing", "server_detecting", "server_starting", "forwarding"] {
        assert!(log.contains(&format!("phase=\"{phase}\"")), "{phase} in {log}");
    }
    assert!(!log.contains("let me in") && !log.contains("p'a"), "{log}");
    // Other users of either computer see the arguments of its programs.
    let seen = [stand.lines("calls"), stand.lines("curls")];
    assert!(seen[1].iter().any(|line| line.contains("/auth/session")));
    assert!(!seen.concat().iter().any(|line| line.contains("$HOME `x`") || line.contains("let me in")), "{seen:?}");

    // The server stays, and the next connect finds it.
    stand.end();
    assert_eq!(stand.servers(), [ready["remotePort"].to_string()]);
    let again = stand.ready();
    assert_eq!((&again["remotePort"], &again["localPort"], &again["startedByUs"]), (&ready["remotePort"], &ready["localPort"], &json!(false)));
    assert_eq!(stand.lines("installs").len(), 1);
}

#[test]
fn a_server_that_is_not_kept_ends_with_the_connection() {
    let stand = Box::new("ended");
    let _engine = stand.enter();
    let save = |name: &str| stand.save(json!({ "nickname": name, "remoteOpenchamber": { "mode": "managed", "keepRunning": false } }));
    save("Started for me");
    let ready = stand.ready();
    assert_eq!(stand.servers().len(), 1);
    // Without a password the windows know the machine by its name too.
    let host = || stand.saved("desktop-hosts.json")["hosts"][0].clone();
    assert_eq!((&host()["label"], &host()["url"], host().get("clientToken")), (&json!("Started for me"), &ready["localUrl"], None));
    stand.end();
    assert!(stand.servers().is_empty());
    assert_eq!(stand.status()["phase"], "idle");
    save("Renamed");
    assert_eq!(host()["label"], "Renamed");
    stand.ready();
    assert_eq!(host()["label"], "Renamed");
    stand.end();
    let left: Vec<_> = fs::read_dir(stand.folder.join("data/ssh/ended")).unwrap().collect();
    assert!(left.is_empty(), "the programs ssh asks stay behind");
}

#[test]
fn a_server_of_another_version_is_replaced() {
    let stand = Box::new("old");
    let _engine = stand.enter();
    let port = free_port();
    let old = include_str!("stand_openchamber.py").replace("@VERSION@", "1.0.0");
    let path = stand.folder.join("home/.openchamber/npm-global/bin/openchamber");
    program(&path, &old);
    assert!(std::process::Command::new(&path).args(["serve", "--hostname", "127.0.0.1", "--port", &port.to_string()])
        .env("HOME", stand.folder.join("home")).status().unwrap().success());
    stand.save(json!({ "remoteOpenchamber": { "mode": "managed", "preferredPort": port } }));
    let ready = stand.ready();
    assert_eq!((&ready["remotePort"], &ready["startedByUs"]), (&json!(port), &json!(true)));
    let log = stand.log();
    assert!(log.contains(&format!("Updating remote OpenChamber from 1.0.0 to {}", session::VERSION.as_str())), "{log}");
    assert!(log.contains(&format!("Replacing the managed server on remote port {port}: it runs OpenChamber 1.0.0")), "{log}");
}

#[test]
fn a_connect_that_fails_says_why() {
    let stand = Box::new("fails");
    let _engine = stand.enter();
    stand.put("password", "right");
    let auth = json!({ "sshPassword": secret("wrong") });
    for mode in [json!({ "mode": "managed" }), json!({ "mode": "external", "preferredPort": 3000 })] {
        stand.save(json!({ "remoteOpenchamber": mode, "auth": auth }));
        let failed = stand.connect();
        assert_eq!((&failed["phase"], &failed["requiresUserAction"]), (&json!("error"), &json!(true)));
        let detail = failed["detail"].as_str().unwrap();
        assert!(detail.ends_with("me@box: Permission denied (publickey,password)."), "{detail}");
        // Even when ssh itself repeats it.
        assert!(!stand.log().contains("wrong") && !detail.contains("wrong"), "{}", stand.log());
        assert!(stand.log().contains("[redacted]"));
    }
    stand.put("refused", "ssh: connect to host box port 22: Connection refused");
    stand.save(json!({}));
    assert_eq!(stand.connect()["detail"], "ssh: connect to host box port 22: Connection refused");
    stand.save(json!({ "remoteOpenchamber": { "mode": "external" } }));
    assert_eq!(DesktopSsh::connect("fails".into()), Err("External mode requires a preferred remote OpenChamber port".into()));
}

#[test]
fn an_ssh_password_opens_the_tunnel_to_a_running_server_and_its_own_is_checked() {
    let stand = Box::new("external");
    let _engine = stand.enter();
    stand.put("password", "right");
    stand.save(json!({ "auth": { "sshPassword": secret("right"), "openchamberPassword": secret(UI_PASSWORD) } }));
    let port = stand.ready()["remotePort"].clone();
    stand.end();
    let external = |password: &str| stand.save(json!({ "remoteOpenchamber": { "mode": "external", "preferredPort": port },
        "auth": { "sshPassword": secret("right"), "openchamberPassword": secret(password) } }));
    external(UI_PASSWORD);
    assert_eq!(stand.ready()["startedByUs"], json!(false));
    stand.end();
    assert_eq!(stand.servers(), [port.to_string()], "a server of someone else is left alone");
    external("other");
    assert_eq!(stand.connect()["detail"], "Remote OpenChamber requires UI authentication and configured password was rejected (auth status 401)");
    // Nothing runs on that port.
    stand.save(json!({ "remoteOpenchamber": { "mode": "external", "preferredPort": free_port() }, "auth": { "sshPassword": secret("right") } }));
    assert_eq!(stand.connect()["detail"], "Remote OpenChamber probe failed (info status 0, health status 0)");
}

#[test]
fn a_disconnect_ends_an_install() {
    let stand = Box::new("cancel");
    let _engine = stand.enter();
    stand.put("hold", "");
    stand.save(json!({}));
    DesktopSsh::connect("cancel".into()).unwrap();
    stand.wait("the install", |status| status["phase"] == "installing" && !stand.lines("installs").is_empty());
    // A second press changes nothing.
    DesktopSsh::connect("cancel".into()).unwrap();
    assert_eq!(stand.status()["phase"], "installing");
    stand.end();
    std::thread::sleep(Duration::from_millis(300));
    assert_eq!((stand.status()["phase"].clone(), stand.servers().len()), (json!("idle"), 0));
    // What ran over there ends on its own.
    fs::remove_file(stand.folder.join("hold")).unwrap();
    let since = Instant::now();
    while !stand.folder.join("home/.openchamber/npm-global/bin/openchamber").exists() && since.elapsed() < Duration::from_secs(20) {
        std::thread::sleep(Duration::from_millis(20));
    }
    std::thread::sleep(Duration::from_millis(300));
    stand.ready();
}

#[test]
fn other_forwards_open_too_and_a_failed_one_is_only_told() {
    let stand = Box::new("forwards");
    let _engine = stand.enter();
    stand.save(json!({}));
    let remote = stand.ready()["remotePort"].clone();
    stand.end();
    let taken = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let taken_port = taken.local_addr().unwrap().port();
    for mode in ["managed", "external"] {
        let port = free_port();
        stand.save(json!({ "remoteOpenchamber": { "mode": mode, "preferredPort": remote }, "portForwards": [
            { "id": "web", "enabled": true, "type": "local", "localPort": port, "remotePort": remote },
            { "id": "busy", "enabled": true, "type": "local", "localPort": taken_port, "remotePort": remote },
            { "id": "off", "enabled": false, "type": "local", "localPort": 1, "remotePort": remote },
        ] }));
        let ready = stand.ready();
        let detail = ready["detail"].as_str().unwrap();
        assert!(detail.starts_with(&format!("SSH instance is ready with forward warnings: busy: bind [127.0.0.1]:{taken_port}: Address already in use")), "{detail}");
        assert!(!detail.contains("web:") && !detail.contains("off:"), "{detail}");
        assert!(get(&format!("http://127.0.0.1:{port}")).contains("server-1"));
        stand.end();
        assert!(std::net::TcpStream::connect(("127.0.0.1", port)).is_err(), "it ends with the connection");
    }
}

#[test]
fn a_dropped_managed_tunnel_is_opened_again_to_the_same_server() {
    let stand = Box::new("dropped");
    let _engine = stand.enter();
    stand.save(json!({}));
    let ready = stand.ready();
    let pid = connections().lock().unwrap()["dropped"].child.as_ref().unwrap().id();
    assert!(std::process::Command::new("kill").args(["-9", &pid.to_string()]).status().unwrap().success());
    stand.wait("the drop", |status| status["phase"] == "degraded");
    let again = stand.wait("the next try", |status| ["ready", "error"].contains(&status["phase"].as_str().unwrap()));
    assert_eq!((&again["phase"], &again["localPort"], &again["remotePort"]), (&json!("ready"), &ready["localPort"], &ready["remotePort"]), "{again}\n{}", stand.log());
    assert_eq!(stand.servers().len(), 1);
}

#[test]
fn a_server_that_is_not_kept_ends_when_the_next_try_fails() {
    let stand = Box::new("lost");
    let _engine = stand.enter();
    stand.save(json!({ "remoteOpenchamber": { "mode": "managed", "keepRunning": false } }));
    stand.ready();
    stand.put("broken", "");
    let pid = connections().lock().unwrap()["lost"].child.as_ref().unwrap().id();
    assert!(std::process::Command::new("kill").args(["-9", &pid.to_string()]).status().unwrap().success());
    let status = stand.wait("the failed try", |status| status["phase"] == "error");
    assert_eq!(status["detail"], "Remote command failed");
    session::closed(Some("lost"));
    assert!(stand.servers().is_empty());
}

/// The quit ends every tunnel of the process, so this test has one of its own.
#[test]
fn quitting_leaves_neither_an_ssh_nor_a_server() {
    const ALONE: &str = "OC_TEST_SSH_QUIT_MANAGED";
    if std::env::var_os(ALONE).is_none() {
        let name = "ssh::managed_tests::quitting_leaves_neither_an_ssh_nor_a_server";
        let ran = std::process::Command::new(std::env::current_exe().unwrap()).args(["--exact", name]).env(ALONE, "1").output().unwrap();
        let said = String::from_utf8_lossy(&ran.stdout);
        assert!(ran.status.success() && said.contains("1 passed"), "{said}{}", String::from_utf8_lossy(&ran.stderr));
        return;
    }
    use std::{future::Future, pin::pin, task::{Context, Poll, Waker}};
    let quit = || {
        let mut ending = pin!(DesktopSsh::shutdown_all());
        while ending.as_mut().poll(&mut Context::from_waker(Waker::noop())) != Poll::Ready(Ok(())) {
            std::thread::sleep(Duration::from_millis(5));
        }
    };
    let stand = Box::new("quit-managed");
    let _engine = stand.enter();
    let program = format!("{}/ssh ", stand.folder.display());
    let left = || String::from_utf8(std::process::Command::new("pgrep").args(["-f", &program]).output().unwrap().stdout).unwrap();
    stand.save(json!({ "remoteOpenchamber": { "mode": "managed", "keepRunning": false } }));

    // While a new connect waits for the old one to stop its server.
    stand.ready();
    assert_ne!(left(), "");
    stand.put("hold-stop", "");
    DesktopSsh::connect("quit-managed".into()).unwrap();
    stand.wait("the stop", |_| stand.folder.join("stopping").exists());
    let quitting = std::thread::spawn(quit);
    std::thread::sleep(Duration::from_millis(500));
    assert!(!quitting.is_finished(), "the server still runs");
    fs::remove_file(stand.folder.join("hold-stop")).unwrap();
    quitting.join().unwrap();
    assert!(stand.servers().is_empty());
    assert_eq!(left(), "");

    // While OpenChamber is installed.
    fs::remove_file(stand.folder.join("home/.openchamber/npm-global/bin/openchamber")).unwrap();
    stand.put("hold", "");
    DesktopSsh::connect("quit-managed".into()).unwrap();
    stand.wait("the install", |status| status["phase"] == "installing" && stand.lines("installs").len() == 2);
    quit();
    let after = left();
    fs::remove_file(stand.folder.join("hold")).unwrap();
    assert_eq!(after, "");
}

/// The same against a real ssh server: `OC_TEST_SSH` is the command, `OC_TEST_SSH_PASSWORD` its password.
#[test]
#[ignore = "needs an ssh server with a password sign-in, and installs OpenChamber there"]
fn a_real_machine_gets_openchamber_and_ends_it() {
    let (command, password) = (std::env::var("OC_TEST_SSH").unwrap(), std::env::var("OC_TEST_SSH_PASSWORD").unwrap());
    let stand = Box::new("real");
    *SSH_PROGRAM.lock().unwrap() = None;
    let _engine = stand.enter();
    let save = |password: &str, keep: bool| stand.save(json!({ "sshCommand": command, "remoteOpenchamber": { "mode": "managed", "keepRunning": keep },
        "auth": { "sshPassword": secret(password), "openchamberPassword": secret(UI_PASSWORD) } }));
    save("not this one", true);
    let failed = stand.connect();
    println!("wrong password: {}", failed["detail"]);
    assert!(failed["detail"].as_str().unwrap().contains("Permission denied"));
    save(&password, true);
    let connect = |what: &str| {
        DesktopSsh::connect("real".into()).unwrap();
        let since = Instant::now();
        while !["ready", "error"].contains(&stand.status()["phase"].as_str().unwrap()) {
            assert!(since.elapsed() < Duration::from_secs(400), "{}", stand.log());
            std::thread::sleep(Duration::from_millis(50));
        }
        println!("{what}: {} after {:?}\n{}", stand.status(), since.elapsed(), stand.log());
        assert_eq!(stand.status()["phase"], "ready");
        assert!(!stand.log().contains(&password) && !stand.log().contains("p'a"));
        stand.status()
    };
    let first = connect("installed");
    assert!(get(first["localUrl"].as_str().unwrap()).contains(" 200 "));
    assert!(stand.saved("desktop-hosts.json")["hosts"][0]["clientToken"].as_str().is_some_and(|token| !token.is_empty()));
    stand.end();
    save(&password, false);
    let again = connect("again");
    assert_eq!((&again["remotePort"], &again["startedByUs"]), (&first["remotePort"], &json!(false)));
    stand.end();
    save(&password, true);
    assert_eq!(connect("after the stop")["startedByUs"], json!(true), "the server was stopped");
}
