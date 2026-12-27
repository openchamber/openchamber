//! What a connection holds besides its ssh process: how it signs in, the way its commands go, and
//! the server to stop when it ends. `establish` is the mode "Start it for me" (`managed`), the
//! Electron app's `connectBlocking`.

use std::{
    collections::VecDeque,
    io::{Read, Write},
    net::{SocketAddr, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Command},
    sync::{Arc, Condvar, LazyLock, Mutex, atomic::{AtomicU64, Ordering}},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use serde_json::{Value, json};

use crate::hosts::enterprise;
use super::{Connection, Forward, Fresh, Given, SshCommand, door::took, can_stay, choose_port, connections, forwards, push_log, remote, resolve, said_by_ssh, spawn_ssh, status_value, talk};

/// The version of `@openchamber/web` this app was built with: the server it carries itself.
pub(super) static VERSION: LazyLock<String> = LazyLock::new(|| {
    serde_json::from_str::<Value>(include_str!("../../../../../web/package.json")).ok()
        .and_then(|manifest| manifest.get("version")?.as_str().map(str::to_owned)).unwrap_or_default()
});

const STOP_LIMIT: Duration = Duration::from_secs(10);
const MAX_ERROR_CHARS: usize = 2000;

/// How ssh gets a password: it runs our program, which answers with the value in its environment, and
/// shows ssh's question to the user when there is none.
#[derive(Clone, Default)]
pub(super) struct Auth {
    askpass: PathBuf,
    ssh_password: Option<String>,
    ui_password: Option<String>,
}

/// Folders of the connection, removed when it ends.
struct Files(Vec<PathBuf>);

impl Drop for Files {
    fn drop(&mut self) {
        for path in &self.0 {
            let _ = std::fs::remove_dir_all(path);
        }
    }
}

pub(super) fn password(instance: &Value, name: &str) -> Option<String> {
    let secret = instance.get("auth")?.get(name)?;
    let value = secret.get("value")?.as_str()?.trim();
    (secret.get("enabled")?.as_bool()? && !value.is_empty()).then(|| value.to_owned())
}

fn write_program(path: &Path, content: &str) -> Result<(), String> {
    let write = || {
        std::fs::write(path, content)?;
        #[cfg(unix)]
        std::fs::set_permissions(path, std::os::unix::fs::PermissionsExt::from_mode(0o700))?;
        std::io::Result::Ok(())
    };
    write().map_err(|error| format!("{}: {error}", path.display()))
}

impl Auth {
    /// Puts the programs ssh asks into the app's data folder. Each connect has a folder of its own: an
    /// earlier one that is still ending removes its programs.
    fn write(id: &str, generation: u64, instance: &Value) -> Result<(Self, Files), String> {
        let name: String = id.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '_' }).collect();
        let folder = nsh_core::data_dir().ok_or("The app has no data folder")?.join("ssh").join(name).join(generation.to_string());
        std::fs::create_dir_all(&folder).map_err(|error| format!("{}: {error}", folder.display()))?;
        let programs: &[(&str, &str)] = if cfg!(windows) {
            &[("askpass.cmd", include_str!("askpass.cmd")), ("askpass.ps1", include_str!("askpass.ps1"))]
        } else {
            &[("askpass.sh", include_str!("askpass.sh"))]
        };
        let files = Files(vec![folder.clone()]);
        for (name, content) in programs {
            write_program(&folder.join(name), content)?;
        }
        let askpass = folder.join(programs[0].0);
        Ok((Self { askpass, ssh_password: password(instance, "sshPassword"), ui_password: password(instance, "openchamberPassword") }, files))
    }

    pub(super) fn apply(&self, command: &mut Command) {
        let own = |name| std::env::var(name).ok().filter(|value| !value.trim().is_empty());
        command.env("SSH_ASKPASS_REQUIRE", "force").env("SSH_ASKPASS", &self.askpass)
            .env("DISPLAY", own("DISPLAY").unwrap_or_else(|| "1".into()));
        if let Some(password) = &self.ssh_password {
            command.env("OPENCHAMBER_SSH_ASKPASS_VALUE", password);
        }
        if let Some(program) = own("SSH_ASKPASS").filter(|program| Path::new(program.trim()) != self.askpass) {
            command.env("OPENCHAMBER_SSH_ASKPASS_FALLBACK", program.trim());
        }
    }

    /// `text` as it may be shown and logged.
    pub(super) fn clean(&self, text: &str) -> String {
        let mut text: String = text.chars().filter(|c| !c.is_ascii_control() || matches!(c, '\t' | '\n' | '\r')).collect();
        // Also as JSON and a shell write them; the longest first, as one may be a part of another.
        let mut secrets: Vec<String> = [&self.ssh_password, &self.ui_password].into_iter().flatten().flat_map(|secret| {
            let inside = |quoted: String| quoted[1..quoted.len() - 1].to_owned();
            [secret.clone(), inside(json!(secret).to_string()), inside(remote::quote(secret))]
        }).collect();
        secrets.sort_by_key(|secret| std::cmp::Reverse(secret.len()));
        for secret in &secrets {
            text = text.replace(secret.as_str(), "[redacted]");
        }
        let text = text.trim();
        if text.chars().count() <= MAX_ERROR_CHARS {
            return text.to_owned();
        }
        text.chars().take(MAX_ERROR_CHARS - 3).chain("...".chars()).collect()
    }
}

/// The way commands go to the machine: through the ssh that is signed in already where ssh can share
/// it (`control`), each with a sign-in of its own on Windows.
#[derive(Clone)]
struct Shell {
    command: SshCommand,
    auth: Auth,
    control: Option<PathBuf>,
}

const INDEPENDENT: [&str; 4] = ["-o", "ControlMaster=no", "-o", "ControlPath=none"];

/// Our own options and then the user's: ssh keeps the first value it is given. `alone` is for Windows, where
/// nobody can be asked about a machine seen for the first time; what the user set for that comes first.
pub(super) fn options<'a>(own: impl IntoIterator<Item = &'a str>, command: &SshCommand, alone: bool) -> Vec<String> {
    let unknown: &[&str] = if alone { &["-o", "StrictHostKeyChecking=accept-new"] } else { &[] };
    own.into_iter().map(str::to_owned).chain(command.args.iter().cloned()).chain(unknown.iter().map(|part| (*part).to_owned())).collect()
}

/// Reads the script from its input: arguments are open to every user of that machine, and a script may
/// hold the OpenChamber password. All of it is read before it runs, so that no command in it takes the rest.
const RUN_INPUT: &str = r#"sh -lc 'eval "$(cat)"'"#;

impl Shell {
    fn ssh(&self, own: &[&str], script: Option<&str>, go_on: &dyn Fn() -> bool) -> Result<(bool, String, String), String> {
        let mut command = Command::new(super::ssh_program());
        self.auth.apply(&mut command);
        let shared = self.control.as_ref().map(|control| format!("ControlPath={}", control.display()));
        let way = shared.as_ref().map_or(INDEPENDENT, |shared| ["-o", "ControlMaster=no", "-o", shared]);
        command.args(options(way.iter().chain(own).copied(), &self.command, shared.is_none())).arg(&self.command.destination);
        command.args(script.map(|_| RUN_INPUT));
        talk(&mut command, script, go_on)
    }

    fn run(&self, script: &str, timeout: u64, go_on: &dyn Fn() -> bool) -> Result<String, String> {
        let (well, out, error) = self.ssh(&["-o", &format!("ConnectTimeout={timeout}"), "-T"], Some(script), go_on)?;
        if well {
            return Ok(out);
        }
        let said = [error, out].iter().map(|text| self.auth.clean(text)).find(|text| !text.is_empty());
        Err(said.unwrap_or_else(|| "Remote command failed".into()))
    }

    /// Tells the ssh that is signed in to do `what`.
    fn order(&self, what: &str, more: &[String], go_on: &dyn Fn() -> bool) -> Result<(bool, String), String> {
        let mut own = vec!["-o", "BatchMode=yes", "-o", "ConnectTimeout=3", "-O", what];
        own.extend(more.iter().map(String::as_str));
        let (well, out, error) = self.ssh(&own, None, go_on)?;
        Ok((well, self.auth.clean(if error.trim().is_empty() { &out } else { &error })))
    }
}

/// Lives as long as the connection does.
pub(super) struct Session {
    shell: Shell,
    /// The server to stop at the end: its program and port.
    stop: Option<(String, u64)>,
    /// The user's other forwards with an ssh of their own.
    forwards: Vec<(String, Child)>,
    other: Vec<(String, [String; 2], Option<u16>)>,
    _files: Files,
}

impl Session {
    /// What stays of it while a dropped tunnel waits to be opened again.
    pub(super) fn between(mut self) -> Option<Self> {
        for (_, mut child) in self.forwards.drain(..) {
            let _ = child.kill();
            let _ = child.wait();
        }
        self.stop.is_some().then_some(self)
    }

    /// Why the tunnel has to be opened again although its own ssh runs: another forward's has ended.
    pub(super) fn lost_forward(&mut self) -> Option<String> {
        self.forwards.iter_mut().find_map(|(id, child)| (!matches!(child.try_wait(), Ok(None))).then(|| format!("Extra SSH forward {id} exited")))
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        for (_, child) in &mut self.forwards {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

/// What still runs for a machine, by its id. A quit waits for all of it: an ssh would outlive the app.
static WORK: (Mutex<Vec<(String, Kind)>>, Condvar) = (Mutex::new(Vec::new()), Condvar::new());

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Kind {
    Connect,
    Close,
}

pub(super) struct Work(String, Kind);

impl Work {
    pub(super) fn begin(id: &str, kind: Kind) -> Self {
        if let Ok(mut work) = WORK.0.lock() {
            work.push((id.to_owned(), kind));
        }
        Self(id.to_owned(), kind)
    }
}

impl Drop for Work {
    fn drop(&mut self) {
        if let Ok(mut work) = WORK.0.lock() && let Some(at) = work.iter().position(|(id, kind)| *id == self.0 && *kind == self.1) {
            work.swap_remove(at);
        }
        WORK.1.notify_all();
    }
}

/// Ends what `connection` holds. A server that goes with the connection is stopped first, over the ssh
/// that ends after it; that is not waited for here, see `closed`.
pub(super) fn close(id: &str, connection: &mut Connection) {
    let (child, session) = (connection.child.take(), connection.session.take());
    let end = |child: Option<Child>| {
        if let Some(mut child) = child {
            let _ = child.kill();
            let _ = child.wait();
        }
    };
    let Some((session, (path, port))) = session.and_then(|mut session| session.stop.take().map(|stop| (session, stop))) else {
        return end(child);
    };
    let work = Work::begin(id, Kind::Close);
    std::thread::spawn(move || {
        let since = Instant::now();
        remote::stop(&|script| session.shell.run(script, STOP_LIMIT.as_secs(), &|| since.elapsed() < STOP_LIMIT), &path, port);
        end(child);
        drop(session);
        drop(work);
    });
}

/// Waits until the earlier connections of `id` are over, or for a quit everything of every machine.
pub(super) fn closed(id: Option<&str>) {
    let Ok(work) = WORK.0.lock() else { return };
    let runs = |work: &mut Vec<(String, Kind)>| work.iter().any(|(of, kind)| id.is_none_or(|id| of == id && *kind == Kind::Close));
    let _ = WORK.1.wait_timeout_while(work, STOP_LIMIT + Duration::from_secs(5), runs);
}

/// A folder of its own for ssh's socket: whoever could put a socket there would get the commands.
/// In `/tmp` when `temp` is too long: a socket's path has at most 103 bytes on macOS, and ssh first
/// makes it under a name 17 bytes longer.
fn control_folder(temp: &Path) -> Result<PathBuf, String> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |now| now.subsec_nanos());
    let name = format!("ocssh-{:x}-{:x}{now:x}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed));
    let fits = temp.join(&name).as_os_str().len() + "/s".len() + 17 <= 103;
    let folder = if fits || cfg!(windows) { temp } else { Path::new("/tmp") }.join(name);
    #[cfg(unix)]
    let made = std::os::unix::fs::DirBuilderExt::mode(&mut std::fs::DirBuilder::new(), 0o700).create(&folder);
    #[cfg(not(unix))]
    let made = std::fs::create_dir(&folder);
    made.map_err(|error| format!("{}: {error}", folder.display()))?;
    Ok(folder)
}

/// A connection that is being made.
pub(super) struct Attempt {
    pub id: String,
    pub generation: u64,
    pub instance: Value,
    pub command: SshCommand,
    pub remote_port: Option<u64>,
    pub shared: bool,
    /// The app starts the server itself.
    pub managed: bool,
    pub timeout: u64,
    /// 1 when a dropped tunnel is opened again: on this port and only where it led.
    pub again: Option<(u16, Option<String>)>,
    pub logs: Arc<Mutex<VecDeque<String>>>,
}

impl Attempt {
    fn with<T>(&self, work: impl FnOnce(&mut Connection) -> T) -> Option<T> {
        let mut open = connections().lock().ok()?;
        let connection = open.get_mut(&self.id).filter(|connection| connection.generation == self.generation && connection.phase() != "idle")?;
        Some(work(connection))
    }

    fn wanted(&self) -> bool {
        self.with(|_| ()).is_some()
    }

    fn log(&self, level: &str, line: &str) {
        log(&self.logs, level, line);
    }

    fn phase(&self, phase: &str, detail: &str, port: Option<u64>) {
        self.log("INFO", &format!("phase=\"{phase}\" detail={detail} retry=0 requires_user_action=false"));
        self.with(|connection| connection.status = status_value(&self.id, phase, Some(detail), None, None, port));
    }

    /// The reason stays with the connection, unless it was ended meanwhile.
    pub(super) fn failed(&self, reason: &str) {
        self.log("ERROR", &format!("phase=\"error\" detail={reason} retry=0 requires_user_action=true"));
        self.with(|connection| {
            close(&self.id, connection);
            connection.status = status_value(&self.id, "error", Some(reason), None, None, None);
            connection.status["retryAttempt"] = json!(u32::from(self.again.is_some()));
        });
    }

    /// Starts the connection's ssh, unless nobody waits for it any more.
    fn hold(&self, args: &[String], auth: &Auth) -> Result<(), String> {
        self.with(|connection| spawn_ssh(args, &self.logs, auth).map(|child| connection.child = Some(child))).ok_or(CANCELLED)?
    }

    fn keep(&self, shell: &Shell, files: Files) -> Result<(), String> {
        let mut session = Session { shell: shell.clone(), stop: None, forwards: Vec::new(), other: other_forwards(&self.instance), _files: files };
        Ok(self.with(|connection| {
            // A dropped tunnel's server is still to be stopped, also when this try fails.
            session.stop = connection.session.take().and_then(|mut before| before.stop.take());
            connection.session = Some(session);
        }).ok_or(CANCELLED)?)
    }

    fn same_machine(&self, resolved: Option<&String>) -> Result<(), String> {
        let same = self.again.as_ref().is_none_or(|(_, before)| resolved.is_some() && before.as_ref() == resolved);
        if same {
            return Ok(());
        }
        // Nothing is stopped on a machine that is not the one it runs on.
        self.with(|connection| connection.session = None);
        Err(super::ANOTHER.into())
    }

    fn port(&self) -> Result<u16, String> {
        let port = choose_port(&self.instance, self.again.as_ref().map(|(port, _)| *port), self.shared)?;
        super::note_port(port);
        Ok(port)
    }

    /// The tunnel to watch from here on.
    fn forwarded(&self, local_port: u16, remote_port: u64, resolved: Option<String>, auth: &Auth) -> Result<Forward, String> {
        let local_url = format!("http://127.0.0.1:{local_port}");
        self.with(|connection| {
            connection.status = status_value(&self.id, "forwarding", Some("Setting up port forwards"), Some(&local_url), Some(local_port), Some(remote_port));
            connection.status["startedByUs"] = json!(connection.started);
        }).ok_or(CANCELLED)?;
        Ok(Forward {
            id: self.id.clone(), generation: self.generation, local_port, remote_port, local_url, shared: self.shared,
            attempt: u32::from(self.again.is_some()), resolved, prepared: false, warnings: Vec::new(),
            // The windows go on with what they hold when the tunnel is opened again.
            password: auth.ui_password.clone().filter(|_| self.again.is_none()),
        })
    }

    /// Signs in once; the other commands go through this ssh.
    fn share_sign_in(&self, shell: &Shell, control: &Path) -> Result<(), String> {
        let mut args: Vec<String> = ["-N", "-o", "ControlMaster=yes", "-o", &format!("ControlPath={}", control.display()), "-o", "ControlPersist=no"].map(str::to_owned).into();
        if can_stay() {
            args.extend(super::STAY.map(str::to_owned));
        }
        args.extend(shell.command.args.iter().cloned());
        args.push(shell.command.destination.clone());
        self.hold(&args, &shell.auth)?;
        let since = Instant::now();
        let mut pause = Duration::from_millis(250);
        while since.elapsed() < Duration::from_secs(self.timeout) {
            if shell.order("check", &[], &|| self.wanted())?.0 {
                return Ok(());
            }
            let lives = self.with(|connection| connection.child.as_mut().is_some_and(|child| matches!(child.try_wait(), Ok(None)))).ok_or(CANCELLED)?;
            if !lives {
                // Its last words may still be on their way to the log.
                std::thread::sleep(Duration::from_millis(100));
                let said = self.logs.lock().map(|logs| said_by_ssh(logs.iter()).join("\n")).unwrap_or_default();
                return Err(if said.is_empty() { "SSH master process exited before ready".into() } else { shell.auth.clean(&said) });
            }
            std::thread::sleep(pause);
            pause = (pause * 2).min(Duration::from_secs(2));
        }
        Err("SSH ControlMaster connection timed out".into())
    }

    /// Finds or starts the server on the other machine and opens the tunnel to it.
    pub(super) fn establish(&self) -> Result<Forward, String> {
        closed(Some(&self.id));
        let since = Instant::now();
        let resolved = resolve(&self.command, &|| self.wanted() && since.elapsed() < Duration::from_secs(5)).ok();
        self.same_machine(resolved.as_ref())?;
        self.phase("auth_check", "Checking SSH connectivity", None);
        let (auth, mut files) = Auth::write(&self.id, self.generation, &self.instance)?;
        let control = if cfg!(windows) { None } else {
            let folder = control_folder(&std::env::temp_dir())?;
            files.0.push(folder.clone());
            Some(folder.join("s"))
        };
        let shell = Shell { command: self.command.clone(), auth, control: control.clone() };
        self.keep(&shell, files)?;
        self.phase("master_connecting", if control.is_some() { "Establishing SSH ControlMaster" } else { "Checking SSH connectivity" }, None);
        if let Some(control) = &control {
            self.share_sign_in(&shell, control)?;
        }

        self.phase("remote_probe", "Probing remote platform", None);
        let run = |script: &str| shell.run(script, self.timeout, &|| self.wanted());
        let system = run("uname -s")?.trim().to_lowercase();
        if !["linux", "darwin"].contains(&system.as_str()) {
            return Err(format!("Unsupported remote OS: {system}"));
        }
        let server = if self.managed { self.start_server(&shell)? } else {
            let port = self.remote_port.ok_or("External mode requires a preferred remote OpenChamber port")?;
            self.phase("server_detecting", "Probing external OpenChamber server", Some(port));
            remote::probe(&run, port, shell.auth.ui_password.as_deref(), false)?;
            remote::Server { port, started: false, owned: false, path: String::new() }
        };

        self.phase("forwarding", "Setting up port forwards", Some(server.port));
        let local_port = self.port()?;
        if control.is_some() {
            let (well, said) = shell.order("forward", &forwards(local_port, server.port, self.shared), &|| self.wanted())?;
            if !well {
                return Err(if said.is_empty() { "Failed to start main port forward".into() } else { said });
            }
        } else {
            let args = super::tunnel_args(&self.command, self.timeout, local_port, server.port, self.shared, can_stay());
            self.hold(&args, &shell.auth)?;
        }
        self.with(|connection| connection.started = server.started);
        self.forwarded(local_port, server.port, resolved, &shell.auth)
    }

    /// The server the app looks after there (`managed`): the one that runs or a new one.
    fn start_server(&self, shell: &Shell) -> Result<remote::Server, String> {
        let run = |script: &str| shell.run(script, self.timeout, &|| self.wanted());
        let setting = |name: &str| self.instance.pointer(&format!("/remoteOpenchamber/{name}"));
        let wanted = remote::Wanted {
            version: &VERSION,
            port: self.remote_port,
            method: setting("installMethod").and_then(Value::as_str).unwrap_or("auto"),
            network: setting("bindHost").and_then(Value::as_str) == Some("0.0.0.0"),
            password: shell.auth.ui_password.as_deref(),
        };
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |now| u64::from(now.subsec_micros()));
        let server = remote::ensure(&run, &wanted, 20_000 + now % 30_000, &|progress| match progress {
            remote::Progress::Phase(phase, detail) => self.phase(phase, &detail, None),
            remote::Progress::Log(level, line) => self.log(level, &shell.auth.clean(&line)),
        })?;
        let ends = server.owned && setting("keepRunning").and_then(Value::as_bool) == Some(false);
        let stop = ends.then(|| (server.path.clone(), server.port));
        self.with(|connection| if let Some(session) = &mut connection.session { session.stop = stop }).ok_or(CANCELLED)?;
        Ok(server)
    }
}

/// The user's other forwards as ssh's arguments, each with its id and the port it opens here.
fn other_forwards(instance: &Value) -> Vec<(String, [String; 2], Option<u16>)> {
    let mut list: Vec<(String, [String; 2], Option<u16>)> = Vec::new();
    for entry in instance.get("portForwards").and_then(Value::as_array).into_iter().flatten() {
        let text = |name: &str| entry.get(name).and_then(Value::as_str).map(str::trim).filter(|text| !text.is_empty());
        let port = |name: &str| entry.get(name).and_then(Value::as_u64).and_then(|port| u16::try_from(port).ok()).filter(|port| *port > 0);
        let (Some(id), Some(local)) = (text("id"), port("localPort")) else { continue };
        if entry.get("enabled").and_then(Value::as_bool) == Some(false) || list.iter().any(|(known, ..)| known == id) {
            continue;
        }
        let kind = text("type").unwrap_or("local");
        let here = match text("localHost") {
            Some("0.0.0.0") if kind == "remote" || !enterprise::network_access_blocked() => "0.0.0.0",
            Some("localhost") => "localhost",
            _ => "127.0.0.1",
        };
        let there = text("remoteHost").unwrap_or("127.0.0.1");
        let forward = match (kind, port("remotePort")) {
            ("dynamic", _) => ["-D".into(), format!("{here}:{local}")],
            ("remote", Some(remote)) => ["-R".into(), format!("{there}:{remote}:{here}:{local}")],
            (_, Some(remote)) => ["-L".into(), format!("{here}:{local}:{there}:{remote}")],
            _ => continue,
        };
        list.push((id.to_owned(), forward, (kind == "local").then_some(local)));
    }
    list
}

/// What is left to do once the tunnel is up and before it is ready: the user's other forwards, whose
/// failures are only told, and the sign-in with the saved password. The windows get the machine
/// signed in.
pub(super) fn prepare(forward: &mut Forward, ssh: u32) -> Result<(), String> {
    forward.prepared = true;
    let shell = connections().lock().ok()
        .and_then(|mut open| forward.connection(&mut open)?.session.as_ref().map(|session| (session.shell.clone(), session.other.clone())));
    if let Some((shell, others)) = shell {
        for (id, args, listens_at) in others {
            let opened = open_other(forward, &shell, &id, &args).and_then(|()| {
                let Some(port) = listens_at else { return Ok(()) };
                std::thread::sleep(Duration::from_millis(100));
                TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_secs(1)).map(drop)
                    .map_err(|_| format!("local listener 127.0.0.1:{port} is not reachable"))
            });
            if let Err(reason) = opened {
                forward.warnings.push(format!("{id}: {reason}"));
            }
        }
    }
    let given = match forward.password.take() {
        Some(password) => sign_in(forward, ssh, &password)?,
        None => None,
    };
    if let Ok(mut open) = connections().lock() && let Some(connection) = forward.connection(&mut open) {
        // A tunnel opened again does not sign in: what the first one got may not be saved yet.
        let given = given.or_else(|| connection.fresh.take()?.given);
        connection.fresh = Some(Fresh { local_port: forward.local_port, given });
    }
    Ok(())
}

fn open_other(forward: &Forward, shell: &Shell, id: &str, args: &[String; 2]) -> Result<(), String> {
    let failed = || format!("Failed to configure extra SSH forward {id}");
    if shell.control.is_some() {
        let since = Instant::now();
        let (well, said) = shell.order("forward", args, &|| since.elapsed() < Duration::from_secs(10))?;
        return if well { Ok(()) } else { Err(Some(said).filter(|said| !said.is_empty()).unwrap_or_else(failed)) };
    }
    let mut all = options(INDEPENDENT.into_iter().chain(["-o", "ExitOnForwardFailure=yes", "-N"]), &shell.command, cfg!(windows));
    all.extend(args.iter().cloned());
    all.push(shell.command.destination.clone());
    let logs = Arc::default();
    let mut child = spawn_ssh(&all, &logs, &shell.auth)?;
    std::thread::sleep(Duration::from_millis(250));
    if !matches!(child.try_wait(), Ok(None)) {
        let said = logs.lock().map(|logs| said_by_ssh(logs.iter()).join("\n")).unwrap_or_default();
        return Err(if said.is_empty() { failed() } else { said });
    }
    let mut kept = Some(child);
    if let Ok(mut open) = connections().lock() && let Some(session) = forward.connection(&mut open).and_then(|connection| connection.session.as_mut()) {
        session.forwards.extend(kept.take().map(|child| (id.to_owned(), child)));
    }
    if let Some(mut unwanted) = kept {
        let _ = unwanted.kill();
        let _ = unwanted.wait();
    }
    Ok(())
}

/// Signs in to the server behind a tunnel that is up with the saved OpenChamber password (Electron's
/// `issueClientToken`), as long as `ssh` is what answers at the port.
fn sign_in(forward: &Forward, ssh: u32, password: &str) -> Result<Option<Given>, String> {
    const LABEL: &str = "OpenChamber Desktop SSH";
    let given = |answer: &Value, name: &str| {
        let of = |name: &str| answer.get(name).and_then(Value::as_str).map(str::trim).filter(|text| !text.is_empty()).map(str::to_owned);
        Some(Given { token: of(name)?, server_id: of("serverId") })
    };
    let login = json!({ "password": password, "trustDevice": true, "issueClientToken": true, "clientLabel": LABEL });
    let (status, cookies, answer) = post(forward, ssh, "/auth/session", "", &login)?;
    if !(200..300).contains(&status) {
        return Err(format!("Configured OpenChamber UI password was rejected by forwarded server (status {status})"));
    }
    if let Some(given) = given(&answer, "clientToken") {
        return Ok(Some(given));
    }
    if cookies.is_empty() {
        return Ok(None);
    }
    let (status, _, answer) = post(forward, ssh, "/api/client-auth/clients", &cookies, &json!({ "label": LABEL }))?;
    Ok(if (200..300).contains(&status) { given(&answer, "token") } else { None })
}

/// The status, the cookies and the JSON the server answers with.
fn post(forward: &Forward, ssh: u32, path: &str, cookies: &str, body: &Value) -> Result<(u16, String, Value), String> {
    const LIMIT: Duration = Duration::from_secs(10);
    let at = SocketAddr::from(([127, 0, 0, 1], forward.local_port));
    let failed = |error: std::io::Error| format!("The server did not answer through the tunnel: {error}");
    let mut server = TcpStream::connect_timeout(&at, LIMIT).map_err(failed)?;
    if !took(ssh, forward.shared, at, server.local_addr().map_err(failed)?) {
        return Err(format!("Port {} is already in use by another program", forward.local_port));
    }
    server.set_read_timeout(Some(LIMIT)).map_err(failed)?;
    let body = body.to_string();
    let cookies = if cookies.is_empty() { String::new() } else { format!("Cookie: {cookies}\r\n") };
    // HTTP/1.0: the answer comes in one piece and ends with the connection.
    let request = format!("POST {path} HTTP/1.0\r\nHost: {at}\r\nAccept: application/json\r\nContent-Type: application/json\r\n{cookies}Content-Length: {}\r\n\r\n{body}", body.len());
    server.write_all(request.as_bytes()).map_err(failed)?;
    let mut answer = Vec::new();
    server.read_to_end(&mut answer).map_err(failed)?;
    let answer = String::from_utf8_lossy(&answer);
    let (head, body) = answer.split_once("\r\n\r\n").unwrap_or((&answer, ""));
    let status = head.split_whitespace().nth(1).and_then(|status| status.parse().ok()).ok_or("The server did not answer through the tunnel")?;
    let cookies: Vec<&str> = head.lines().filter_map(|line| line.split_once(':'))
        .filter(|(name, _)| name.eq_ignore_ascii_case("set-cookie"))
        .filter_map(|(_, value)| value.split(';').next().map(str::trim)).collect();
    Ok((status, cookies.join("; "), serde_json::from_str(body).unwrap_or(Value::Null)))
}

pub(super) const CANCELLED: &str = "The connection was cancelled";

pub(super) fn log(logs: &Mutex<VecDeque<String>>, level: &str, line: &str) {
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |now| now.as_millis());
    push_log(logs, format!("[{now}] [{level}] {line}"));
}

#[cfg(test)]
mod tests {
    use super::{Auth, SshCommand, options};

    #[cfg(unix)]
    #[test]
    fn a_long_temp_folder_leaves_room_for_the_socket() {
        use std::os::unix::{fs::PermissionsExt, net::UnixListener};
        let short = std::env::temp_dir().join(format!("oc-t{}", std::process::id()));
        let long = short.join("long".repeat(20));
        std::fs::create_dir_all(&long).unwrap();
        for (temp, within) in [(&short, short.as_path()), (&long, std::path::Path::new("/tmp"))] {
            let folder = super::control_folder(temp).unwrap();
            assert_eq!(folder.parent(), Some(within));
            assert_eq!(folder.metadata().unwrap().permissions().mode() & 0o777, 0o700);
            let made = UnixListener::bind(folder.join(format!("s.{}", "x".repeat(16))));
            std::fs::remove_dir_all(&folder).unwrap();
            made.unwrap();
        }
        std::fs::remove_dir_all(short).unwrap();
    }

    #[test]
    fn what_the_user_set_about_unknown_machines_comes_before_ours() {
        let command = SshCommand { args: vec!["-o".into(), "StrictHostKeyChecking=yes".into()], destination: "box".into() };
        assert_eq!(options(["-N"], &command, true), ["-N", "-o", "StrictHostKeyChecking=yes", "-o", "StrictHostKeyChecking=accept-new"]);
        assert_eq!(options(["-N"], &command, false), ["-N", "-o", "StrictHostKeyChecking=yes"]);
    }

    #[test]
    fn a_password_is_cut_out_however_it_is_written() {
        let auth = Auth { ssh_password: Some("abc".into()), ui_password: Some(r#"abc'1"2"#.into()), ..Auth::default() };
        let said = r#"abc | abc'1"2 | {"password":"abc'1\"2"} | 'abc'\''1"2'"#;
        assert_eq!(auth.clean(said), r#"[redacted] | [redacted] | {"password":"[redacted]"} | '[redacted]'"#);
    }
}
