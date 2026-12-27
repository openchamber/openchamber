//! SSH machines (`desktop_ssh_*`): an OpenChamber server on another machine
//! reached through an SSH tunnel to a local port. The SSH command the user
//! typed is checked here with the Electron app's rules (`parseSshCommand` in
//! `ssh-manager.mjs`): only the options that cannot take over the connection
//! or run local commands of ours, no `ControlMaster`, `ProxyCommand` or
//! `BatchMode` of the user's. The tunnel is `ssh -N -L` to the server's port
//! on the other machine (`external` mode: the server already runs there), or
//! one through the ssh that installed and started the server (`managed`, see
//! `session`). A password goes to ssh through a program it asks (`Auth`).
//! Every connection answers to the enterprise policy's `remoteMachines`.

use std::{
    collections::{BTreeSet, HashMap, VecDeque},
    io::{BufRead, BufReader},
    net::{SocketAddr, TcpListener, TcpStream},
    process::{Child, Command, Stdio},
    sync::{
        Arc, Mutex, OnceLock,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use nsh_core::{element::{AppDirs, EngineContext}, prelude::*};
use serde_json::{Map, Value, json};

use crate::hosts::enterprise;

mod door;
mod editor;
#[cfg(all(test, unix))]
mod managed_tests;
mod remote;
mod session;
#[cfg(windows)]
mod windows_job;

use door::door;
#[cfg(all(test, unix))]
pub(crate) use door::tests::{Ssh as TestSsh, told};

const STORE: &str = "desktop-ssh.json";
const MAX_LOG_LINES: usize = 1200;
const DEFAULT_TIMEOUT_SEC: u64 = 60;

static NEXT_GENERATION: AtomicU64 = AtomicU64::new(1);

struct Connection {
    child: Option<Child>,
    /// The checked command the tunnel runs (Electron's `connectedSshParsed`) and the port behind it.
    place: Place,
    /// Which connect this is: a reconnect, even on the same port, is
    /// another one (Electron compares the parsed object).
    generation: u64,
    /// Other devices may come in too (see `tunnel_args`).
    shared: bool,
    /// The sign-in and, for a server this app started, the way to stop it.
    session: Option<session::Session>,
    /// This connect started the server.
    started: bool,
    /// What this connect found out, until it is saved (`keep_fresh`).
    fresh: Option<Fresh>,
    status: Value,
    logs: Arc<Mutex<VecDeque<String>>>,
}

/// Where a tunnel leads.
#[derive(Clone, Debug, PartialEq)]
struct Place {
    command: SshCommand,
    remote_port: Option<u64>,
}

fn place_of(instance: &Value) -> Result<Place, String> {
    Ok(Place {
        command: parse_ssh_command(instance.get("sshCommand").and_then(Value::as_str).unwrap_or_default())?,
        remote_port: instance.pointer("/remoteOpenchamber/preferredPort").and_then(Value::as_u64)
            .filter(|port| (1..=65535).contains(port)),
    })
}

/// Ports of this Mac that were ssh's in this run or that a saved SSH machine is known by. Any program may
/// listen there once ssh does not, so nothing is sent to one but through `door`.
static PORTS: Mutex<BTreeSet<u16>> = Mutex::new(BTreeSet::new());

pub(crate) fn note_port(port: u16) {
    if let Ok(mut ports) = PORTS.lock() {
        ports.insert(port);
    }
}

pub(crate) fn was_port(port: u16) -> bool {
    PORTS.lock().map_or(true, |ports| ports.contains(&port))
}

fn connections() -> &'static Mutex<HashMap<String, Connection>> {
    static CONNECTIONS: OnceLock<Mutex<HashMap<String, Connection>>> = OnceLock::new();
    CONNECTIONS.get_or_init(Default::default)
}

/// The SSH machines and their tunnels.
#[module]
pub struct DesktopSsh;

#[module]
impl DesktopSsh {
    /// The saved SSH machines (JSON `{ instances }`), secrets the user chose
    /// to keep included.
    pub fn instances() -> Result<String, String> {
        let store = read_store()?;
        Ok(json!({ "instances": store.get("instances").cloned().unwrap_or(json!([])) }).to_string())
    }

    /// Saves `{ instances }` (JSON): each one's SSH command must pass the
    /// checks, and a secret is kept only when its `store` is `settings`.
    pub fn set_instances(input: String) -> Result<(), String> {
        let input: Value = serde_json::from_str(&input).map_err(|_| "Invalid SSH configuration".to_owned())?;
        let instances = input.get("instances").and_then(Value::as_array).cloned().ok_or("Invalid SSH configuration")?;
        let mut stored = Vec::new();
        for instance in &instances {
            stored.push(stored_instance(instance)?);
        }
        let mut store = read_store()?;
        let places = |list: Option<&Value>| -> HashMap<String, Option<Place>> {
            list.and_then(Value::as_array).into_iter().flatten()
                .filter_map(|entry| Some((entry.get("id")?.as_str()?.to_owned(), place_of(entry).ok()))).collect()
        };
        let before = places(store.get("instances"));
        store.insert("instances".into(), Value::Array(stored));
        let after = places(store.get("instances"));
        let removed: Vec<String> = before.keys().filter(|id| !after.contains_key(*id)).cloned().collect();
        let moved: Vec<String> = before.iter().filter(|(id, place)| after.get(*id).is_some_and(|now| now != *place))
            .map(|(id, _)| id.clone()).collect();
        let named = store.get("instances").and_then(Value::as_array).into_iter().flatten().filter_map(|entry| {
            let name = entry.get("nickname")?.as_str()?.trim();
            (!name.is_empty()).then_some((entry.get("id")?.as_str()?.to_owned(), name.to_owned()))
        }).collect();
        // The credentials go first: a list that then fails to save asks for sign-in again at worst.
        crate::hosts::follow_instances(&removed, &moved, &named)?;
        for id in removed.iter().chain(&moved) {
            disconnect_inner(id);
        }
        write_store(&store)
    }

    /// `Host` entries of `~/.ssh/config`, the system's config and the files they include (JSON
    /// list of `{ host, pattern, source, sshCommand }`).
    pub fn import_hosts() -> Result<String, String> {
        let home = home_dir().ok_or("No home folder")?;
        Ok(Value::Array(config_hosts(&home, std::path::Path::new("/etc/ssh/ssh_config"))).to_string())
    }

    /// Opens the tunnel of instance `id`; resolves once it is started, its
    /// progress is in `status`.
    pub fn connect(id: String) -> Result<(), String> {
        let open = connections().lock().map_err(|_| "ssh: lock poisoned")?;
        if open.get(&id).is_some_and(Connection::opening) {
            return Ok(());
        }
        drop(open);
        start(&id, None)
    }

    /// Closes the tunnel of instance `id`.
    pub fn disconnect(id: String) {
        disconnect_inner(&id);
    }

    /// Stops and reaps the SSH children owned by this app.
    pub async fn shutdown_all() -> Result<(), String> {
        let ended: Vec<_> = connections().lock().map_err(|_| "ssh: lock poisoned")?.drain().collect();
        let (send, receive) = tokio::sync::oneshot::channel();
        std::thread::spawn(move || {
            for (id, mut connection) in ended {
                session::close(&id, &mut connection);
            }
            session::closed(None);
            let _ = send.send(());
        });
        receive.await.map_err(|_| "The SSH shutdown worker stopped".into())
    }

    /// The tunnels' state (JSON list of Electron's `DesktopSshInstanceStatus`),
    /// of `id` only when given.
    pub fn status(id: Option<String>) -> Result<String, String> {
        let connections = connections().lock().map_err(|_| "ssh: lock poisoned")?;
        let list: Vec<Value> = match id {
            Some(id) => vec![
                connections
                    .get(&id)
                    .map(|c| c.status.clone())
                    .unwrap_or_else(|| status_value(&id, "idle", None, None, None, None)),
            ],
            None => connections.values().map(|c| c.status.clone()).collect(),
        };
        drop(connections);
        // After the reading: a machine told as ready is a saved one.
        keep_fresh();
        Ok(Value::Array(list).to_string())
    }

    /// The last `limit` lines ssh wrote for instance `id`.
    pub fn logs(id: String, limit: u32) -> Vec<String> {
        let connections = connections().lock();
        let Ok(connections) = connections else { return Vec::new() };
        let Some(logs) =
            connections.get(&id).and_then(|c| c.logs.lock().ok().map(|l| l.iter().cloned().collect::<Vec<_>>()))
        else {
            return Vec::new();
        };
        let limit = (limit as usize).clamp(1, MAX_LOG_LINES);
        logs[logs.len().saturating_sub(limit)..].to_vec()
    }

    /// `desktop_open_in_app_over_ssh`: the remote editor link (VS Code,
    /// VS Code Insiders, Zed) for `project_path` on SSH machine `id`, whose
    /// tunnel is ready and leads where the saved entry says. JSON `{ url }`
    /// or Electron's `{ opened: false, reason, settings }`.
    pub async fn editor_link(id: String, app_id: String, project_path: String) -> String {
        let serving = move || {
            let place = saved_place(&id)?;
            let mut open = connections().lock().ok()?;
            let connection = open.get_mut(&id).filter(|connection| connection.place == place)?;
            connection.serving()?;
            Some((connection.generation, connection.place.command.clone()))
        };
        let before = serving();
        let parsed = before.as_ref().map(|(_, parsed)| parsed.clone());
        let (send, receive) = tokio::sync::oneshot::channel();
        std::thread::spawn(move || {
            let _ = send.send(editor::plan(&app_id, parsed.as_ref(), &project_path));
        });
        let planned = receive.await.unwrap_or_else(|_| editor::refusal("unresolved", &[]));
        if planned.get("url").is_some()
            && serving().map(|(generation, _)| generation) != before.map(|(generation, _)| generation)
        {
            return editor::refusal("instance-changed", &[]).to_string();
        }
        planned.to_string()
    }

    /// Forgets instance `id`'s log lines.
    pub fn clear_logs(id: String) {
        if let Ok(connections) = connections().lock()
            && let Some(connection) = connections.get(&id)
            && let Ok(mut logs) = connection.logs.lock()
        {
            logs.clear();
        }
    }
}

/// Opens the tunnel of machine `id` as the saved list describes it now. `dropped` is the tunnel that
/// ended by itself and is opened again: on its own port only, where the windows expect the server,
/// and only while the user has neither disconnected nor connected anew. The windows and the local
/// server go on with the credentials they hold, so it must lead where it led.
fn start(id: &str, dropped: Option<&Forward>) -> Result<(), String> {
    if enterprise::remote_machines_blocked() {
        return Err(enterprise::REFUSAL.into());
    }
    let store = read_store()?;
    let instance = store
        .get("instances")
        .and_then(Value::as_array)
        .and_then(|list| list.iter().find(|entry| entry.get("id").and_then(Value::as_str) == Some(id)))
        .cloned()
        .ok_or("SSH machine not found")?;
    if dropped.is_none() {
        disconnect_inner(id);
    }
    let place = place_of(&instance)?;
    let managed = instance.pointer("/remoteOpenchamber/mode").and_then(Value::as_str) != Some("external");
    if !managed && place.remote_port.is_none() {
        return Err("External mode requires a preferred remote OpenChamber port".into());
    }
    // As in the Electron app, `0.0.0.0` lets other devices in; that is a forward of its own.
    let shared = instance.pointer("/localForward/bindHost").and_then(Value::as_str).map(str::trim) == Some("0.0.0.0")
        && !enterprise::network_access_blocked();
    let timeout =
        instance.get("connectionTimeoutSec").and_then(Value::as_u64).unwrap_or(DEFAULT_TIMEOUT_SEC).clamp(5, 600);
    let generation = NEXT_GENERATION.fetch_add(1, Ordering::Relaxed);

    // Held until the new connection is in the list, so that a disconnect comes either before it or
    // finds it there to end.
    let mut open = connections().lock().map_err(|_| "ssh: lock poisoned")?;
    let (logs, session, fresh) = match dropped {
        Some(dropped) => match dropped.waiting(&mut open) {
            Some(connection) if connection.place != place => return Err(ANOTHER.into()),
            // The server to stop and what is not saved yet go on with the next one.
            Some(connection) => (connection.logs.clone(), connection.session.take(), connection.fresh.take()),
            None => return Ok(()),
        },
        None => Default::default(),
    };
    let attempt = session::Attempt {
        id: id.to_owned(), generation, command: place.command.clone(), remote_port: place.remote_port, instance, shared, managed, timeout,
        again: dropped.map(|dropped| (dropped.local_port, dropped.resolved.clone())), logs: logs.clone(),
    };
    let status = status_value(id, "config_resolved", Some("Resolving SSH command"), None, None, None);
    open.insert(id.to_owned(), Connection { child: None, place, generation, shared, session, started: false, fresh, status, logs });
    let work = session::Work::begin(id, session::Kind::Connect);
    drop(open);
    // The thread reads the saved list when it opens the tunnel again.
    let mut dirs = AppDirs::default();
    dirs.data_dir = nsh_core::data_dir();
    std::thread::spawn(move || {
        let _engine = EngineContext::default().with(dirs).enter();
        let established = attempt.establish();
        drop(work);
        match established {
            Ok(forward) => watch(forward, Duration::from_secs(timeout)),
            Err(reason) => attempt.failed(&reason),
        }
    });
    Ok(())
}

/// What ssh makes of `command` with `~/.ssh/config`: the same words lead to another machine once that
/// file says so.
fn resolve(command: &SshCommand, go_on: &dyn Fn() -> bool) -> Result<String, String> {
    let (known, settings, error) = talk(Command::new(ssh_program()).arg("-G").args(&command.args).arg(&command.destination), None, go_on)?;
    if known {
        return Ok(settings);
    }
    Err(Some(error.trim()).filter(|error| !error.is_empty()).unwrap_or("Failed to resolve SSH config").to_owned())
}

/// The local port of the tunnel: `again` only when one is opened again, where the windows expect it.
fn choose_port(instance: &Value, again: Option<u16>, shared: bool) -> Result<u16, String> {
    let free = |address: &str, port: u16| TcpListener::bind((address, port)).is_ok();
    let is_free = |port: &u16| free("127.0.0.1", *port) && (!shared || free("0.0.0.0", *port));
    if let Some(port) = again {
        return Some(port).filter(is_free).ok_or_else(|| format!("Port {port} is already in use by another program"));
    }
    instance.pointer("/localForward/preferredLocalPort").and_then(Value::as_u64).and_then(|port| u16::try_from(port).ok())
        .filter(|port| *port >= 1024 && is_free(port))
        .or_else(|| (0..20).find_map(|_| free_port().filter(is_free)))
        .ok_or_else(|| "No free local port".into())
}

const ANOTHER: &str = "Could not confirm that this is still the same machine. Connect again";

/// Starts ssh with `args`; the command and what ssh writes go to `logs`.
fn spawn_ssh(args: &[String], logs: &Arc<Mutex<VecDeque<String>>>, auth: &session::Auth) -> Result<Child, String> {
    let mut command = Command::new(ssh_program());
    auth.apply(&mut command);
    command.args(args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let mut child = command.spawn().map_err(|error| format!("ssh could not start: {error}"))?;
    push_log(logs, format!("ssh {}", args.join(" ")));
    #[cfg(windows)]
    if let Err(error) = windows_job::ends_with_app(&child) {
        session::log(logs, "WARN", &format!("ssh may outlive the app: {error}"));
    }
    if let Some(stderr) = child.stderr.take() {
        let (logs, auth) = (logs.clone(), auth.clone());
        std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                push_log(&logs, auth.clean(&line));
            }
        });
    }
    Ok(child)
}

#[cfg(not(test))]
fn ssh_program() -> &'static str {
    "ssh"
}

/// A test puts a program of its own in ssh's place.
#[cfg(test)]
static SSH_PROGRAM: Mutex<Option<String>> = Mutex::new(None);

/// Held by the test that does.
#[cfg(test)]
static SSH_TURN: Mutex<()> = Mutex::new(());

#[cfg(test)]
fn ssh_program() -> String {
    SSH_PROGRAM.lock().unwrap().clone().unwrap_or_else(|| "ssh".into())
}

/// The port to reach SSH machine `id` at, the app's own (`door`), when its tunnel is ready (the
/// server's `sshForward.open`, Electron's `readyForwardPort`). The thread that reads the server's
/// requests asks: the app's data folder is not known there, so the saved list cannot be read.
pub(crate) fn ready_forward_port(id: &str) -> Option<u16> {
    let (place, at) = {
        let mut open = connections().lock().ok()?;
        let connection = open.get_mut(id)?;
        (connection.place.text(), connection.serving()?.to_owned())
    };
    door(id, &place, &at).ok()?.rsplit(':').next()?.parse().ok()
}

/// The ids of the saved SSH machines. While the list cannot be read nobody knows them, and a saved
/// entry's address, a port of this Mac, must not be taken for a server's.
pub(crate) fn saved_ids() -> Result<Vec<String>, String> {
    Ok(read_store()?.get("instances").and_then(Value::as_array).into_iter().flatten()
        .filter_map(|entry| Some(entry.get("id")?.as_str()?.to_owned())).collect())
}

pub(crate) fn is_saved(id: &str) -> Result<bool, String> {
    Ok(saved_ids()?.iter().any(|saved| saved == id))
}

/// What the user calls SSH machine `id`.
pub(crate) fn label(id: &str) -> String {
    let store = read_store().ok();
    let entry = store.as_ref().and_then(|store| store.get("instances")).and_then(Value::as_array)
        .and_then(|list| list.iter().find(|entry| entry.get("id").and_then(Value::as_str) == Some(id)));
    entry.and_then(|entry| [entry.get("nickname"), entry.pointer("/sshParsed/destination")].into_iter().flatten()
        .filter_map(Value::as_str).map(str::trim).find(|name| !name.is_empty()).map(str::to_owned))
        .unwrap_or_else(|| id.to_owned())
}

/// The way to a server: the address to send to, the app's own (`door`) in front of a tunnel, and whether
/// it still leads there. A tunnel's does while its ssh lives, a direct one always.
pub(crate) struct Way {
    pub url: String,
    /// Where the tunnel leads, as `place_text`; `None` for a direct way.
    pub place: Option<String>,
    pub open: Arc<dyn Fn() -> bool + Send + Sync>,
}

impl Connection {
    fn phase(&self) -> &str {
        self.status.get("phase").and_then(Value::as_str).unwrap_or_default()
    }

    /// Whether a connect is under way.
    fn opening(&self) -> bool {
        !["", "idle", "error", "degraded", "ready"].contains(&self.phase())
    }

    /// The address of the tunnel while it is ready. Its ssh process is asked itself: once it is gone,
    /// any program may take the port.
    fn serving(&mut self) -> Option<&str> {
        let lives = self.child.as_mut().is_some_and(|child| matches!(child.try_wait(), Ok(None)));
        let ready = self.phase() == "ready";
        if lives && ready { self.status.get("localUrl")?.as_str() } else { None }
    }
}

impl Place {
    /// Text that changes when the machine is pointed elsewhere.
    fn text(&self) -> String {
        json!([self.command.args, self.command.destination, self.remote_port]).to_string()
    }
}

/// The ssh process behind a ready tunnel.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Holder {
    generation: u64,
    pid: u32,
    shared: bool,
}

/// The ssh that serves machine `id` at `url` now, if it leads to `place` (`Place::text`).
fn holder(id: &str, place: &str, url: &str) -> Option<Holder> {
    let mut open = connections().lock().ok()?;
    let connection = open.get_mut(id).filter(|connection| connection.place.text() == place)?;
    connection.serving().filter(|at| *at == url)?;
    Some(Holder { generation: connection.generation, pid: connection.child.as_ref()?.id(), shared: connection.shared })
}

/// Whether `url` leads to machine `id` at `place` right now.
fn leads(id: &str, place: &Place, url: &str) -> bool {
    connections().lock().is_ok_and(|mut open| {
        open.get_mut(id).is_some_and(|connection| connection.place == *place && connection.serving() == Some(url))
    })
}

fn saved_place(id: &str) -> Option<Place> {
    let store = read_store().ok()?;
    place_of(store.get("instances")?.as_array()?.iter().find(|entry| entry.get("id").and_then(Value::as_str) == Some(id))?).ok()
}

/// Where machine `id` leads, as the saved list says.
#[cfg(test)]
pub(crate) fn place_text(id: &str) -> Option<String> {
    Some(saved_place(id)?.text())
}

/// A tunnel that is up.
pub(crate) struct Ready {
    /// Where ssh listens. It names the machine in the saved list; nothing is sent there.
    pub at: String,
    /// The address to send to, see `door`.
    pub url: String,
    pub place: String,
}

/// Machine `id`'s tunnel, while it is up and leads where the saved entry says.
pub(crate) fn ready_at(id: &str) -> Option<Ready> {
    let place = saved_place(id)?;
    let at = {
        let mut open = connections().lock().ok()?;
        open.get_mut(id).filter(|connection| connection.place == place)?.serving()?.to_owned()
    };
    let place = place.text();
    Some(Ready { url: door(id, &place, &at).ok()?, at, place })
}

#[cfg(test)]
fn ready_url(id: &str) -> Option<String> {
    Some(ready_at(id)?.at)
}

/// Machine `id`'s tunnel, opened first when it is not up or leads elsewhere. `wanted` turns
/// false when the user chose another server meanwhile.
pub(crate) async fn open_tunnel(id: &str, wanted: &impl Fn() -> bool) -> Result<Way, String> {
    let status = |key: &str| connections().lock().ok()
        .and_then(|open| open.get(id)?.status.get(key).and_then(Value::as_str).map(str::to_owned));
    let place = saved_place(id).ok_or("SSH machine not found")?;
    let opening = connections().lock().is_ok_and(|open| open.get(id).is_some_and(|connection| connection.place == place && connection.opening()));
    if !opening && ready_at(id).is_none() {
        DesktopSsh::connect(id.to_owned())?;
    }
    loop {
        match status("phase").as_deref() {
            Some("ready") => {
                keep_fresh();
                let at = status("localUrl").ok_or("The tunnel has no address")?;
                let led_to = place.text();
                let url = door(id, &led_to, &at)?;
                let id = id.to_owned();
                let open = Arc::new(move || leads(&id, &place, &at));
                return if open() { Ok(Way { url, place: Some(led_to), open }) } else { Err("The SSH connection ended".into()) };
            }
            None | Some("idle" | "error" | "degraded") => return Err(status("detail").unwrap_or_else(|| "The SSH connection failed".into())),
            Some(_) if wanted() => timer(Duration::from_millis(200)).await,
            Some(_) => return Err("Another server was chosen".into()),
        }
    }
}

/// ssh's arguments for the tunnel. It keeps the first value an option is given, so what the tunnel
/// relies on comes before the user's options, and all of it before `~/.ssh/config`: a shared master
/// connection (`ControlMaster`) would listen in another process.
///
/// The app itself always goes through 127.0.0.1: on a wildcard address alone another program could
/// hold 127.0.0.1 beside ssh and get what is meant for it. `shared` adds the way in for other
/// devices; ssh ends when it cannot hold both. On Linux nobody can: there the wildcard address
/// alone keeps 127.0.0.1 from every other program.
fn tunnel_args(command: &SshCommand, timeout: u64, local_port: u16, remote_port: u64, shared: bool, stays: bool) -> Vec<String> {
    let own = ["-N", "-o", "ExitOnForwardFailure=yes", "-o", "ControlMaster=no", "-o", "ControlPath=none"];
    let stay: &[&str] = if stays { &STAY } else { &[] };
    let mut args = session::options(own.iter().chain(stay).copied(), command, cfg!(windows));
    args.extend(["-o".into(), format!("ConnectTimeout={timeout}")]);
    args.extend(forwards(local_port, remote_port, shared));
    args.push(command.destination.clone());
    args
}

fn forwards(local_port: u16, remote_port: u64, shared: bool) -> Vec<String> {
    let addresses: &[&str] = match shared {
        false => &["127.0.0.1"],
        true if cfg!(target_os = "linux") => &["0.0.0.0"],
        true => &["127.0.0.1", "0.0.0.0"],
    };
    addresses.iter().flat_map(|address| ["-L".into(), format!("{address}:{local_port}:127.0.0.1:{remote_port}")]).collect()
}

/// Keeps ssh from leaving its process behind for another one, which would hold the port unseen.
const STAY: [&str; 2] = ["-o", "ForkAfterAuthentication=no"];

/// Whether this Mac's ssh knows `STAY`; one before 8.7 refuses to start with it, and cannot be told
/// to fork by an option either.
fn can_stay() -> bool {
    static KNOWN: OnceLock<bool> = OnceLock::new();
    *KNOWN.get_or_init(|| answer_of(Command::new("ssh").args(STAY).arg("-V"), Duration::from_secs(5)).is_ok_and(|(known, _)| known))
}

/// Whether `command` ended well and what it wrote, waiting for it no longer than `limit`.
fn answer_of(command: &mut Command, limit: Duration) -> Result<(bool, String), String> {
    let name = command.get_program().to_string_lossy().into_owned();
    let started = Instant::now();
    match converse(command, None, &|| started.elapsed() < limit)? {
        Some((well, out, _)) => Ok((well, out)),
        None => Err(format!("{name} did not answer in time")),
    }
}

/// The same with what it wrote as an error, for as long as `go_on` says.
fn talk(command: &mut Command, input: Option<&str>, go_on: &dyn Fn() -> bool) -> Result<(bool, String, String), String> {
    converse(command, input, go_on)?.ok_or_else(|| session::CANCELLED.into())
}

fn converse(command: &mut Command, input: Option<&str>, go_on: &dyn Fn() -> bool) -> Result<Option<(bool, String, String)>, String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    fn read(from: Option<impl std::io::Read + Send + 'static>) -> impl FnOnce() -> String {
        let reading = from.map(|mut from| std::thread::spawn(move || {
            let mut text = Vec::new();
            let _ = from.read_to_end(&mut text);
            String::from_utf8_lossy(&text).into_owned()
        }));
        move || reading.and_then(|reading| reading.join().ok()).unwrap_or_default()
    }
    let name = command.get_program().to_string_lossy().into_owned();
    let mut child = command.stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() }).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()
        .map_err(|error| format!("{name} could not start: {error}"))?;
    #[cfg(windows)]
    let _ = windows_job::ends_with_app(&child);
    if let (Some(input), Some(mut to)) = (input.map(str::to_owned), child.stdin.take()) {
        // It may be read only after the sign-in.
        std::thread::spawn(move || std::io::Write::write_all(&mut to, input.as_bytes()));
    }
    let (out, error) = (read(child.stdout.take()), read(child.stderr.take()));
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return Ok(Some((status.success(), out(), error()))),
            Ok(None) if go_on() => std::thread::sleep(Duration::from_millis(10)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Ok(None);
            }
        }
    }
}

/// Whether process `pid` itself holds 127.0.0.1:`port`, as the system tells it: by listening there, or
/// for a `shared` tunnel on Linux on the wildcard address (see `tunnel_args`). An answer on
/// the port, or what ssh writes, proves nothing: another program may have taken the port first, and
/// the other machine's banner comes out of ssh too.
fn listens(pid: u32, port: u16, shared: bool) -> Result<bool, String> {
    if cfg!(target_os = "linux") {
        let Ok(table) = std::fs::read_to_string(format!("/proc/{pid}/net/tcp")) else { return Ok(false) };
        let address = format!("{}:{port:04X}", if shared { "00000000" } else { "0100007F" });
        let sockets: Vec<String> = table.lines().map(|line| line.split_whitespace().collect::<Vec<_>>())
            .filter(|fields| fields.get(1) == Some(&address.as_str()) && fields.get(3) == Some(&"0A"))
            .filter_map(|fields| fields.get(9).map(|inode| format!("socket:[{inode}]"))).collect();
        return Ok(std::fs::read_dir(format!("/proc/{pid}/fd")).is_ok_and(|open| open.flatten()
            .any(|entry| std::fs::read_link(entry.path()).is_ok_and(|to| sockets.iter().any(|socket| to.as_os_str() == socket.as_str())))));
    }
    let pid = pid.to_string();
    if cfg!(windows) {
        let address = format!("127.0.0.1:{port}");
        return Ok(windows_connections()?.lines().map(|line| line.split_whitespace().collect::<Vec<_>>())
            .any(|fields| fields.get(1) == Some(&address.as_str()) && fields.get(2) == Some(&"0.0.0.0:0") && fields.last() == Some(&pid.as_str())));
    }
    let mut command = Command::new("/usr/sbin/lsof");
    command.args(["-nP", "-a", "-p", &pid, &format!("-iTCP@127.0.0.1:{port}"), "-sTCP:LISTEN", "-t"]);
    let (_, text) = answer_of(&mut command, Duration::from_secs(5))?;
    Ok(text.lines().any(|line| line.trim() == pid))
}

/// Every TCP connection on Windows with the process that holds it.
fn windows_connections() -> Result<String, String> {
    Ok(answer_of(Command::new("netstat").args(["-ano", "-p", "TCP"]), Duration::from_secs(5))?.1)
}

/// The process on the `server` side of the connection from `client`, in what `windows_connections` tells.
/// The words for the states are translated there, so they are not read.
fn server_of(connections: &str, server: SocketAddr, client: SocketAddr) -> Option<u32> {
    let (server, client) = (server.to_string(), client.to_string());
    connections.lines().map(|line| line.split_whitespace().collect::<Vec<_>>())
        .find(|fields| fields.get(1) == Some(&server.as_str()) && fields.get(2) == Some(&client.as_str()))?
        .last()?.parse().ok()
}

struct Forward {
    id: String,
    generation: u64,
    local_port: u16,
    remote_port: u64,
    local_url: String,
    /// Other devices may come in too.
    shared: bool,
    /// 1 for a tunnel opened again after a drop, until it is ready.
    attempt: u32,
    /// Where ssh was told to go when the tunnel opened, see `resolve`.
    resolved: Option<String>,
    /// The rest of the work before it is ready is done, see `prepare`.
    prepared: bool,
    /// The saved OpenChamber password, for a server that was not signed in to yet.
    password: Option<String>,
    /// The user's other forwards that did not open.
    warnings: Vec<String>,
}

/// A client token and the id of the server that gave it.
pub(crate) struct Given {
    pub token: String,
    pub server_id: Option<String>,
}

struct Fresh {
    local_port: u16,
    given: Option<Given>,
}

/// Saves what the connects found out: the local port, so that the next one takes the same, and the
/// machine's entry with the sign-in for the saved password. Runs where the rest of the app writes these files, not on the
/// thread of the connect.
fn keep_fresh() {
    let fresh: Vec<_> = {
        let Ok(mut open) = connections().lock() else { return };
        open.iter_mut().filter(|(_, connection)| connection.phase() == "ready")
            .filter_map(|(id, connection)| Some((id.clone(), connection.fresh.take()?, connection.place.text(), connection.logs.clone()))).collect()
    };
    for (id, Fresh { local_port, given }, place, logs) in fresh {
        let signed_in = crate::hosts::keep_connected(&id, &place, &format!("http://127.0.0.1:{local_port}"), given);
        for error in [signed_in, keep_local_port(&id, local_port)].into_iter().filter_map(Result::err) {
            session::log(&logs, "WARN", &format!("Could not save the connection: {error}"));
        }
    }
}

fn keep_local_port(id: &str, port: u16) -> Result<(), String> {
    let mut store = read_store()?;
    let instance = store.get_mut("instances").and_then(Value::as_array_mut)
        .and_then(|list| list.iter_mut().find(|entry| entry.get("id").and_then(Value::as_str) == Some(id)));
    let Some(instance) = instance.filter(|entry| entry.pointer("/localForward/preferredLocalPort").and_then(Value::as_u64) != Some(port.into())) else {
        return Ok(());
    };
    if !instance["localForward"].is_object() {
        instance["localForward"] = json!({});
    }
    instance["localForward"]["preferredLocalPort"] = json!(port);
    write_store(&store)
}

/// Watches a tunnel until it ends. One that was ready is opened again once, as Electron's
/// `spawnMonitor` does; when that fails the user has to act.
fn watch(mut forward: Forward, timeout: Duration) {
    watch_ssh(&mut forward, timeout);
    if !connections().lock().is_ok_and(|mut open| forward.waiting(&mut open).is_some()) {
        return;
    }
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |now| now.as_millis() as u64);
    std::thread::sleep(Duration::from_millis(1100 + now % 700));
    let Err(reason) = start(&forward.id, Some(&forward)) else { return };
    forward.attempt = 1;
    if let Ok(mut open) = connections().lock()
        && let Some(connection) = forward.waiting(&mut open)
    {
        connection.status = forward.failed(&reason);
        // Refused by the policy, or it leads elsewhere now: nothing is stopped over there.
        connection.session = None;
    }
}

fn watch_ssh(forward: &mut Forward, timeout: Duration) {
    let started = Instant::now();
    let address = SocketAddr::from(([127, 0, 0, 1], forward.local_port));
    loop {
        std::thread::sleep(Duration::from_millis(500));
        let ssh = {
            let Ok(mut open) = connections().lock() else { return };
            let Some(connection) = forward.connection(&mut open) else { return };
            if forward.ended(connection) {
                return;
            }
            if connection.phase() == "ready" {
                continue;
            }
            connection.child.as_ref().map(Child::id)
        };
        let held = ssh.map_or(Ok(false), |ssh| listens(ssh, forward.local_port, forward.shared))
            .map(|held| held && TcpStream::connect_timeout(&address, Duration::from_millis(300)).is_ok());
        if held == Ok(true) && !forward.prepared && let Some(ssh) = ssh && let Err(reason) = {
            let _work = session::Work::begin(&forward.id, session::Kind::Connect);
            session::prepare(forward, ssh)
        } {
            if let Ok(mut open) = connections().lock() && let Some(connection) = forward.connection(&mut open) && connection.opening() {
                session::close(&forward.id, connection);
                connection.status = forward.failed(&reason);
            }
            return;
        }
        if !forward.settle(held, started.elapsed() > timeout) {
            return;
        }
    }
}

impl Forward {
    /// This tunnel's connection, unless another one took its place.
    fn connection<'a>(&self, open: &'a mut HashMap<String, Connection>) -> Option<&'a mut Connection> {
        open.get_mut(&self.id).filter(|connection| connection.generation == self.generation)
    }

    /// The same while it waits to be opened again.
    fn waiting<'a>(&self, open: &'a mut HashMap<String, Connection>) -> Option<&'a mut Connection> {
        self.connection(open).filter(|connection| connection.phase() == "degraded")
    }

    /// Whether there is no ssh to watch any more, with the reason kept when it ended by itself.
    fn ended(&self, connection: &mut Connection) -> bool {
        let lost = connection.session.as_mut().and_then(session::Session::lost_forward);
        if lost.is_none() && connection.child.as_mut().is_some_and(|child| matches!(child.try_wait(), Ok(None))) {
            return false;
        }
        if let Some(mut child) = connection.child.take() {
            let _ = child.kill();
            let _ = child.wait();
            let detail = lost.or_else(|| connection.logs.lock().ok().and_then(|logs| why_it_ended(logs.iter())));
            let reason = detail.as_deref().unwrap_or("ssh exited");
            let was_ready = connection.phase() == "ready";
            connection.status = if was_ready {
                let mut status = status_value(&self.id, "degraded", Some(&format!("{reason}. Reconnecting")), None, None, None);
                status["retryAttempt"] = json!(1);
                status
            } else {
                self.failed(reason)
            };
            if was_ready {
                // The next try finds its server running, or stops it.
                connection.session = connection.session.take().and_then(session::Session::between);
            } else {
                session::close(&self.id, connection);
            }
        }
        true
    }

    fn failed(&self, detail: &str) -> Value {
        let mut status = status_value(&self.id, "error", Some(detail), None, None, Some(self.remote_port));
        status["retryAttempt"] = json!(self.attempt);
        status
    }

    /// Keeps what was found out about the port while the connections were free to change: the user may
    /// have disconnected meanwhile. `false` when there is nothing left to watch.
    fn settle(&self, held: Result<bool, String>, late: bool) -> bool {
        let Ok(mut open) = connections().lock() else { return false };
        let Some(connection) = self.connection(&mut open) else { return false };
        if self.ended(connection) || connection.phase() != "forwarding" {
            return false;
        }
        if held == Ok(true) {
            let detail = match self.warnings.as_slice() {
                [] => "SSH instance is ready".to_owned(),
                warnings => format!("SSH instance is ready with forward warnings: {}", warnings.join("; ")),
            };
            connection.status =
                status_value(&self.id, "ready", Some(&detail), Some(&self.local_url), Some(self.local_port), Some(self.remote_port));
            connection.status["startedByUs"] = json!(connection.started);
            return true;
        }
        if !late {
            return true;
        }
        session::close(&self.id, connection);
        connection.status = self.failed(&match held {
            Err(reason) => format!("The tunnel did not open in time: {reason}"),
            Ok(_) => "The tunnel did not open in time".to_owned(),
        });
        false
    }
}

/// What the last ssh said, without the lines of our own (`session::log`).
fn said_by_ssh<'a>(lines: impl DoubleEndedIterator<Item = &'a String>) -> Vec<&'a str> {
    let ours = |line: &str| line.strip_prefix('[').is_some_and(|rest| rest.starts_with(|c: char| c.is_ascii_digit()));
    let mut said: Vec<_> = lines.rev().take_while(|line| !line.starts_with("ssh -")).map(String::as_str).filter(|line| !ours(line)).collect();
    said.reverse();
    said
}

/// The reason in it: the address it could not listen on, otherwise its last line.
fn why_it_ended<'a>(lines: impl DoubleEndedIterator<Item = &'a String>) -> Option<String> {
    let said = said_by_ssh(lines);
    said.iter().rev().find(|line| line.starts_with("bind [")).or(said.last()).map(|line| (*line).to_owned())
}

fn disconnect_inner(id: &str) {
    let Ok(mut connections) = connections().lock() else { return };
    if let Some(connection) = connections.get_mut(id) {
        session::close(id, connection);
        connection.status = status_value(id, "idle", None, None, None, None);
    }
}

fn status_value(
    id: &str,
    phase: &str,
    detail: Option<&str>,
    local_url: Option<&str>,
    local_port: Option<u16>,
    remote_port: Option<u64>,
) -> Value {
    let mut status = Map::new();
    status.insert("id".into(), json!(id));
    status.insert("phase".into(), json!(phase));
    if let Some(detail) = detail {
        status.insert("detail".into(), json!(detail));
    }
    if let Some(url) = local_url {
        status.insert("localUrl".into(), json!(url));
    }
    if let Some(port) = local_port {
        status.insert("localPort".into(), json!(port));
    }
    if let Some(port) = remote_port {
        status.insert("remotePort".into(), json!(port));
    }
    status.insert("startedByUs".into(), json!(false));
    status.insert("retryAttempt".into(), json!(0));
    status.insert("requiresUserAction".into(), json!(phase == "error"));
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    status.insert("updatedAtMs".into(), json!(now));
    Value::Object(status)
}

fn push_log(logs: &Mutex<VecDeque<String>>, line: String) {
    if let Ok(mut logs) = logs.lock() {
        logs.push_back(line);
        while logs.len() > MAX_LOG_LINES {
            logs.pop_front();
        }
    }
}

fn free_port() -> Option<u16> {
    TcpListener::bind(("127.0.0.1", 0)).ok()?.local_addr().ok().map(|address| address.port())
}

/// An SSH command checked as the Electron app's `parseSshCommand` checks it.
#[derive(Clone, Debug, PartialEq)]
struct SshCommand {
    destination: String,
    args: Vec<String>,
}

fn split_shell_words(input: &str) -> Result<Vec<String>, String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    let (mut single, mut double) = (false, false);
    let mut chars = input.chars();
    while let Some(c) = chars.next() {
        match c {
            '\\' if !single => {
                if let Some(next) = chars.next() {
                    current.push(next);
                }
            }
            '\'' if !double => single = !single,
            '"' if !single => double = !double,
            c if c.is_whitespace() && !single && !double => {
                if !current.is_empty() {
                    tokens.push(std::mem::take(&mut current));
                }
            }
            c => current.push(c),
        }
    }
    if single || double {
        return Err("Unclosed quote in SSH command".into());
    }
    if !current.is_empty() {
        tokens.push(current);
    }
    Ok(tokens)
}

const DISALLOWED_FLAGS: &[&str] =
    &["-M", "-S", "-O", "-N", "-t", "-T", "-f", "-G", "-W", "-v", "-V", "-q", "-n", "-s", "-e", "-E", "-g"];
const ALLOWED_FLAGS: &[&str] = &["-4", "-6", "-A", "-a", "-C", "-K", "-k", "-X", "-x", "-Y", "-y"];
const ALLOWED_WITH_VALUES: &[&str] =
    &["-B", "-b", "-c", "-D", "-F", "-I", "-i", "-J", "-l", "-m", "-o", "-P", "-p", "-R"];

fn disallowed_o_option(value: &str) -> bool {
    let lower = value.trim().to_lowercase();
    ["controlmaster", "controlpath", "controlpersist", "batchmode", "proxycommand"]
        .iter()
        .any(|prefix| lower.starts_with(prefix))
}

fn parse_ssh_command(raw: &str) -> Result<SshCommand, String> {
    let mut tokens = split_shell_words(raw)?;
    if tokens.is_empty() {
        return Err("SSH command is empty".into());
    }
    if tokens[0] == "ssh" {
        tokens.remove(0);
    }
    if tokens.is_empty() {
        return Err("SSH command must include destination".into());
    }
    let mut args = Vec::new();
    let mut destination: Option<String> = None;
    let mut index = 0;
    while index < tokens.len() {
        let token = &tokens[index];
        if destination.is_some() {
            return Err(format!("SSH command has unsupported trailing argument: {token}"));
        }
        if !token.starts_with('-') {
            destination = Some(token.trim().to_owned());
            index += 1;
            continue;
        }
        if DISALLOWED_FLAGS.contains(&token.as_str()) {
            return Err(format!("SSH option {token} is not allowed"));
        }
        if ALLOWED_FLAGS.contains(&token.as_str()) {
            args.push(token.clone());
            index += 1;
            continue;
        }
        let mut matched = false;
        for option in ALLOWED_WITH_VALUES {
            if token == option {
                let value = tokens.get(index + 1).ok_or_else(|| format!("SSH option {option} requires a value"))?;
                if *option == "-o" && disallowed_o_option(value) {
                    return Err(format!("SSH option -o {value} is not allowed"));
                }
                args.push(token.clone());
                args.push(value.clone());
                index += 2;
                matched = true;
                break;
            }
            if let Some(value) = token.strip_prefix(option).filter(|value| !value.is_empty()) {
                if *option == "-o" && disallowed_o_option(value) {
                    return Err(format!("SSH option -o {value} is not allowed"));
                }
                args.push(token.clone());
                index += 1;
                matched = true;
                break;
            }
        }
        if !matched {
            return Err(format!("Unsupported SSH option: {token}"));
        }
    }
    let destination = destination.filter(|d| !d.is_empty()).ok_or("SSH command must include destination")?;
    Ok(SshCommand { destination, args })
}

fn stored_instance(instance: &Value) -> Result<Value, String> {
    let id = instance
        .get("id")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .ok_or("SSH machine without an id")?;
    let command = instance.get("sshCommand").and_then(Value::as_str).unwrap_or_default().trim().to_owned();
    let parsed = parse_ssh_command(&command)?;
    let mut stored = instance.as_object().cloned().unwrap_or_default();
    stored.insert("id".into(), json!(id));
    stored.insert("sshCommand".into(), json!(command));
    stored.insert("sshParsed".into(), json!({ "destination": parsed.destination, "args": parsed.args }));
    for secret in ["sshPassword", "openchamberPassword"] {
        if let Some(entry) = stored
            .get_mut("auth")
            .and_then(Value::as_object_mut)
            .and_then(|auth| auth.get_mut(secret))
            .and_then(Value::as_object_mut)
            && entry.get("store").and_then(Value::as_str) != Some("settings")
        {
            entry.remove("value");
        }
    }
    Ok(Value::Object(stored))
}

fn home_dir() -> Option<std::path::PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(std::path::PathBuf::from)
}

/// Every host once, by name, as the Electron app lists them; the user's own file comes before the system's.
fn config_hosts(home: &std::path::Path, system: &std::path::Path) -> Vec<Value> {
    let mut hosts = Vec::new();
    let own = home.join(".ssh");
    read_ssh_config(&own.join("config"), &own, home, 0, &mut hosts, &mut Default::default());
    // A set of its own: relative includes of a file that the user's config names too are found only from here.
    read_ssh_config(system, system.parent().unwrap_or(&own), home, 0, &mut hosts, &mut Default::default());
    let name = |host: &Value| host["host"].as_str().unwrap_or_default().to_owned();
    let mut listed = std::collections::HashSet::new();
    hosts.retain(|host| listed.insert(name(host)));
    hosts.sort_by_cached_key(|host| (name(host).to_lowercase(), name(host)));
    hosts
}

fn read_ssh_config(
    path: &std::path::Path,
    base: &std::path::Path,
    home: &std::path::Path,
    depth: u32,
    out: &mut Vec<Value>,
    seen: &mut std::collections::HashSet<std::path::PathBuf>,
) {
    if depth > 8 || !seen.insert(path.to_path_buf()) {
        return;
    }
    let Ok(bytes) = std::fs::read(path) else { return };
    for line in String::from_utf8_lossy(&bytes).lines() {
        let line = line.split('#').next().unwrap_or_default().trim();
        if line.is_empty() {
            continue;
        }
        let (key, rest) = line.split_once(|c: char| c.is_whitespace() || c == '=').unwrap_or((line, ""));
        let values = rest.trim().trim_start_matches('=').trim();
        match key.to_ascii_lowercase().as_str() {
            "include" => {
                // A backslash in a Windows path is no escape.
                let values = &if cfg!(windows) { values.replace('\\', "/") } else { values.to_owned() };
                let tokens = split_shell_words(values).unwrap_or_else(|_| values.split_whitespace().map(str::to_owned).collect());
                for token in &tokens {
                    for included in expand_include(token, base, home) {
                        read_ssh_config(&included, base, home, depth + 1, out, seen);
                    }
                }
            }
            "host" => {
                for host in values.split_whitespace() {
                    if host.starts_with('!') || host == "*" {
                        continue;
                    }
                    let pattern = host.contains(['*', '?']);
                    out.push(json!({ "host": host, "pattern": pattern, "source": path.display().to_string(), "sshCommand": format!("ssh {host}") }));
                }
            }
            _ => {}
        }
    }
}

fn expand_include(token: &str, base: &std::path::Path, home: &std::path::Path) -> Vec<std::path::PathBuf> {
    let expanded =
        if let Some(rest) = token.strip_prefix("~/") { home.join(rest) } else { std::path::PathBuf::from(token) };
    let resolved = if expanded.is_absolute() { expanded } else { base.join(expanded) };
    let name = resolved.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
    if !name.contains(['*', '?']) {
        return if resolved.exists() { vec![resolved] } else { Vec::new() };
    }
    let Some(dir) = resolved.parent().filter(|dir| !dir.to_string_lossy().contains(['*', '?'])) else {
        return Vec::new();
    };
    let mut found: Vec<_> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.file_name().is_some_and(|candidate| glob_match(&name, &candidate.to_string_lossy())))
        .collect();
    found.sort();
    found
}

fn glob_match(pattern: &str, text: &str) -> bool {
    fn go(p: &[char], t: &[char]) -> bool {
        match (p.first(), t.first()) {
            (None, None) => true,
            (Some('*'), _) => go(&p[1..], t) || (!t.is_empty() && go(p, &t[1..])),
            (Some('?'), Some(_)) => go(&p[1..], &t[1..]),
            (Some(a), Some(b)) if a == b => go(&p[1..], &t[1..]),
            _ => false,
        }
    }
    go(&pattern.chars().collect::<Vec<_>>(), &text.chars().collect::<Vec<_>>())
}

fn store_path() -> Result<std::path::PathBuf, String> {
    let dir = nsh_core::data_dir().ok_or("The app has no data folder")?;
    std::fs::create_dir_all(&dir).map_err(|error| format!("The app's data folder: {error}"))?;
    Ok(dir.join(STORE))
}

thread_local! {
    /// The list of an app without a data folder (a headless run), for as long as it runs.
    static UNSAVED: std::cell::RefCell<Map<String, Value>> = std::cell::RefCell::default();
}

#[cfg(test)]
thread_local! {
    static UNREADABLE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

fn read_store() -> Result<Map<String, Value>, String> {
    #[cfg(test)]
    if UNREADABLE.get() {
        return Err("The SSH machines could not be read: test".into());
    }
    if nsh_core::data_dir().is_none() {
        return Ok(UNSAVED.with_borrow(Map::clone));
    }
    let path = store_path()?;
    match std::fs::read(&path) {
        Ok(bytes) => read_list(&bytes).ok_or_else(|| format!("{} is not a list of SSH machines", path.display())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Map::new()),
        Err(error) => Err(format!("The SSH machines could not be read: {error}")),
    }
}

fn read_list(bytes: &[u8]) -> Option<Map<String, Value>> {
    let store: Map<String, Value> = serde_json::from_slice(bytes).ok()?;
    store.get("instances").is_none_or(Value::is_array).then_some(store)
}

fn write_store(store: &Map<String, Value>) -> Result<(), String> {
    if nsh_core::data_dir().is_none() {
        UNSAVED.set(store.clone());
        return Ok(());
    }
    crate::hosts::write_private(&store_path()?, &serde_json::to_vec_pretty(store).map_err(|error| error.to_string())?)
}

/// Puts `list` in place of the saved one in a test, past everything `set_instances` does.
#[cfg(test)]
pub(crate) fn set_list(list: Value) {
    write_store(list.as_object().unwrap()).unwrap();
}

/// Saves machine `id` in a test and has its tunnel up at `url`, with a sleeping process for its ssh.
#[cfg(all(test, unix))]
pub(crate) fn hold_tunnel(id: &str, command: &str, url: &str) {
    hold_tunnel_by(id, command, url, Command::new("sleep").arg("60").spawn().unwrap());
}

/// The same with `child` as its ssh.
#[cfg(all(test, unix))]
fn hold_tunnel_by(id: &str, command: &str, url: &str, child: Child) {
    let machine = json!({ "id": id, "nickname": "Box", "sshCommand": command, "remoteOpenchamber": { "mode": "external", "preferredPort": 3000 } });
    DesktopSsh::set_instances(json!({ "instances": [machine] }).to_string()).unwrap();
    let port = url.rsplit(':').next().and_then(|port| port.parse().ok());
    port.into_iter().for_each(note_port);
    connections().lock().unwrap().insert(id.to_owned(), Connection {
        child: Some(child),
        place: place_of(&machine).unwrap(),
        generation: NEXT_GENERATION.fetch_add(1, Ordering::Relaxed),
        shared: false,
        session: None,
        started: false,
        fresh: None,
        status: status_value(id, "ready", None, Some(url), port, Some(3000)),
        logs: Default::default(),
    });
}

/// Puts a held tunnel into `phase`.
#[cfg(all(test, unix))]
pub(crate) fn set_phase(id: &str, phase: &str) {
    connections().lock().unwrap().get_mut(id).unwrap().status["phase"] = json!(phase);
}

/// Kills the ssh of a held tunnel; its status still says `ready`.
#[cfg(all(test, unix))]
pub(crate) fn end_tunnel(id: &str) {
    let mut open = connections().lock().unwrap();
    let child = open.get_mut(id).unwrap().child.as_mut().unwrap();
    child.kill().unwrap();
    child.wait().unwrap();
}

#[cfg(test)]
mod tests {
    use super::{SshCommand, glob_match, parse_ssh_command};

    #[test]
    fn a_removed_machine_takes_its_token_along_and_a_closed_tunnel_gets_no_password() {
        use super::{DesktopSsh, connections, json};
        use crate::hosts::{DesktopHosts, set_hosts, sign_in};
        use std::{future::Future, pin::pin, task::{Context, Poll, Waker}};
        let hosts = || serde_json::from_str::<serde_json::Value>(&DesktopHosts::get().unwrap()).unwrap()["hosts"].clone();
        let direct = json!({ "id": "direct", "label": "B", "url": "http://b.test/", "apiUrl": "http://b.test/", "clientToken": "two" });
        let tunnel = json!({ "id": "box", "label": "Box", "url": "http://127.0.0.1:4100/", "apiUrl": "http://127.0.0.1:4100/", "clientToken": "one" });
        DesktopSsh::set_instances(json!({ "instances": [{ "id": "box", "sshCommand": "ssh box" }] }).to_string()).unwrap();
        set_hosts(json!([tunnel, direct]));

        let answer = |id: &str, address: &str| {
            let client = opencode_kit::client::Server::anonymous(address);
            let mut work = pin!(sign_in(id, &client, "", "secret".into(), false, "install".into()));
            work.as_mut().poll(&mut Context::from_waker(Waker::noop()))
        };
        assert!(!connections().lock().unwrap().contains_key("box"));
        assert_eq!(answer("box", "http://127.0.0.1:4100"), Poll::Ready("error"));
        assert_eq!(answer("direct", "http://elsewhere.test"), Poll::Ready("error"));

        DesktopSsh::set_instances(json!({ "instances": [{ "id": "box", "sshCommand": "ssh box", "nickname": "New" }] }).to_string()).unwrap();
        let mut named = tunnel.clone();
        named["label"] = json!("New");
        assert_eq!(hosts(), json!([named, direct]));
        DesktopSsh::set_instances(json!({ "instances": [] }).to_string()).unwrap();
        assert_eq!(hosts(), json!([direct]));
    }

    #[cfg(unix)]
    #[test]
    fn the_local_server_is_told_the_port_of_a_machine_from_its_own_thread() {
        use super::{end_tunnel, hold_tunnel, ready_at, ready_forward_port, set_phase};
        use nsh_core::element::{AppDirs, EngineContext};
        let folder = std::env::temp_dir().join(format!("oc-ssh-port-{}", std::process::id()));
        let mut dirs = AppDirs::default();
        dirs.data_dir = Some(folder.clone());
        let _engine = EngineContext::default().with(dirs).enter();
        let asked = || std::thread::spawn(|| ready_forward_port("hub")).join().unwrap();
        hold_tunnel("hub", "ssh box", "http://127.0.0.1:4100");
        assert!(folder.join(super::STORE).is_file());
        let ready = ready_at("hub").unwrap();
        assert_eq!((ready.at.as_str(), asked().map(|port| format!("http://127.0.0.1:{port}"))), ("http://127.0.0.1:4100", Some(ready.url)));
        set_phase("hub", "forwarding");
        assert_eq!(asked(), None);
        set_phase("hub", "ready");
        end_tunnel("hub");
        assert_eq!(asked(), None);
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn an_editor_link_names_the_machine_asked_for_and_only_while_its_tunnel_is_up() {
        use super::{DesktopSsh, end_tunnel, hold_tunnel, set_list};
        use nsh_core::element::{AppDirs, EngineContext};
        let folder = std::env::temp_dir().join(format!("oc-ssh-editor-{}", std::process::id()));
        let mut dirs = AppDirs::default();
        dirs.data_dir = Some(folder.clone());
        let _engine = EngineContext::default().with(dirs).enter();
        let runtime = tokio::runtime::Builder::new_current_thread().build().unwrap();
        let link = |id: &str, path: &str| -> serde_json::Value {
            let planned = DesktopSsh::editor_link(id.into(), "zed".into(), path.into());
            serde_json::from_str(&runtime.block_on(planned)).unwrap()
        };
        let refused = |reason: &str| serde_json::json!({ "opened": false, "reason": reason, "settings": [] });
        hold_tunnel("editor-box", "ssh -p 2222 me@editor-box.test", "http://127.0.0.1:4170");
        assert_eq!(link("editor-box", "/srv/my app"), serde_json::json!({ "url": "zed://ssh/me@editor-box.test:2222/srv/my%20app" }));
        assert_eq!(link("editor-box", "/../evil.test/app"), refused("unsupported"));
        assert_eq!(link("another", "/srv/app"), refused("instance-changed"));
        let moved = serde_json::json!({ "instances": [{
            "id": "editor-box", "nickname": "Box", "sshCommand": "ssh me@elsewhere.test",
            "remoteOpenchamber": { "mode": "external", "preferredPort": 3000 },
        }] });
        set_list(moved);
        assert_eq!(link("editor-box", "/srv/app"), refused("instance-changed"));
        end_tunnel("editor-box");
        assert_eq!(link("editor-box", "/srv/app"), refused("instance-changed"));
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_tunnel_that_ended_or_leads_elsewhere_gets_no_credentials() {
        use super::{Connection, DesktopSsh, Place, connections, json, open_tunnel, place_of, ready_forward_port, ready_url, status_value};
        use crate::hosts::{DesktopHosts, set_hosts};
        use std::{future::Future, io::{Read, Write}, pin::pin, process::Command, task::{Context, Poll, Waker}};
        let machine = |command: &str| json!({ "id": "tun", "sshCommand": command, "remoteOpenchamber": { "mode": "external", "preferredPort": 3000 } });
        let save = |command: &str| DesktopSsh::set_instances(json!({ "instances": [machine(command)] }).to_string()).unwrap();
        save("ssh box");
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let url = format!("http://127.0.0.1:{port}");
        let hold = |place: Place| {
            connections().lock().unwrap().insert("tun".into(), Connection {
                child: Some(Command::new("sleep").arg("60").spawn().unwrap()),
                place,
                generation: 0,
                shared: false,
                session: None,
                started: false,
                fresh: None,
                status: status_value("tun", "ready", None, Some(&url), Some(port), Some(3000)),
                logs: Default::default(),
            });
        };
        let stop = || {
            let mut open = connections().lock().unwrap();
            let child = open.get_mut("tun").unwrap().child.as_mut().unwrap();
            child.kill().unwrap();
            child.wait().unwrap();
        };
        let opened = || match pin!(open_tunnel("tun", &|| true)).as_mut().poll(&mut Context::from_waker(Waker::noop())) {
            Poll::Ready(Ok(tunnel)) => tunnel,
            _ => panic!("the tunnel is up"),
        };

        hold(place_of(&machine("ssh box")).unwrap());
        let tunnel = opened();
        assert_ne!(tunnel.url, url, "nothing is sent to ssh's own port");
        let open = tunnel.open.clone();
        let client = opencode_kit::client::Server::anonymous(&url).with_authorization("Bearer box").while_open(move || open());
        let answers = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut asked = [0; 1024];
            let read = stream.read(&mut asked).unwrap();
            stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}").unwrap();
            (listener, String::from_utf8_lossy(&asked[..read]).to_lowercase())
        });
        client.get("/api/info").unwrap();
        let (listener, asked) = answers.join().unwrap();
        assert!(asked.contains("bearer box"));

        // ssh is gone, though its status still says `ready`, and another program holds the port.
        stop();
        listener.set_nonblocking(true).unwrap();
        assert!(client.get("/api/info").is_err());
        let (inbox, _stream) = {
            let (_, _, inbox) = opencode_kit::client::connect(client.clone(), std::sync::Arc::new(|| {}));
            (inbox.recv_timeout(std::time::Duration::from_secs(5)), inbox)
        };
        assert!(matches!(inbox, Ok(opencode_kit::client::Incoming::StreamDown(_))));
        assert!(ready_url("tun").is_none() && ready_forward_port("tun").is_none());
        assert_eq!(listener.accept().map(|_| ()).unwrap_err().kind(), std::io::ErrorKind::WouldBlock, "nothing reached the port");

        // The same id with another command is another machine.
        hold(place_of(&machine("ssh box")).unwrap());
        assert_eq!(ready_url("tun"), Some(url.clone()));
        assert!(ready_forward_port("tun").is_some_and(|given| given != port));
        let token = || serde_json::from_str::<serde_json::Value>(&DesktopHosts::get().unwrap()).unwrap()["hosts"][0].get("clientToken").cloned();
        set_hosts(json!([{ "id": "tun", "url": url, "clientToken": "box" }]));
        save("ssh box");
        assert_eq!(token(), Some(json!("box")));
        save("ssh other");
        assert_eq!(token(), None);
        assert!(!client.is_open() && ready_url("tun").is_none());
        assert!(connections().lock().unwrap()["tun"].child.is_none(), "the tunnel to the old machine is closed");
        hold(place_of(&machine("ssh box")).unwrap());
        assert!(ready_url("tun").is_none(), "a tunnel to the old machine does not serve the new one");
        stop();
        connections().lock().unwrap().remove("tun");
    }

    #[cfg(unix)]
    #[test]
    fn a_token_given_by_one_machine_is_not_kept_for_the_one_that_took_its_place() {
        use super::{Connection, DesktopSsh, UNREADABLE, connections, json, place_of, status_value};
        use crate::hosts::{DesktopHosts, carrier, sign_in_with, switch_target};
        use std::{future::Future, pin::pin, process::Command, task::{Context, Poll, Waker}};
        fn now<T>(work: impl Future<Output = T>) -> T {
            match pin!(work).as_mut().poll(&mut Context::from_waker(Waker::noop())) {
                Poll::Ready(answer) => answer,
                Poll::Pending => panic!("it waits"),
            }
        }
        let machine = |command: &str| json!({ "id": "place", "nickname": "Box", "sshCommand": command, "remoteOpenchamber": { "mode": "external", "preferredPort": 3000 } });
        // Both tunnels come up on the machine's preferred port.
        let lead_to = |command: &str| {
            DesktopSsh::set_instances(json!({ "instances": [machine(command)] }).to_string()).unwrap();
            connections().lock().unwrap().insert("place".into(), Connection {
                child: Some(Command::new("sleep").arg("60").spawn().unwrap()),
                place: place_of(&machine(command)).unwrap(),
                generation: 0,
                shared: false,
                session: None,
                started: false,
                fresh: None,
                status: status_value("place", "ready", None, Some("http://127.0.0.1:4100"), Some(4100), Some(3000)),
                logs: Default::default(),
            });
        };
        let hosts = || serde_json::from_str::<serde_json::Value>(&DesktopHosts::get().unwrap()).unwrap()["hosts"].clone();
        let client = || {
            let tunnel = now(super::open_tunnel("place", &|| true)).ok().unwrap();
            opencode_kit::client::Server::anonymous(&tunnel.url).while_open(move || (tunnel.open)())
        };
        let given = |token: &str| Ok(json!({ "ok": true, "token": token }).to_string());

        lead_to("ssh a");
        assert_eq!(now(sign_in_with("place", &client(), async |_| given("of a"))), "ok");
        assert_eq!(hosts()[0]["clientToken"], "of a");
        assert_eq!(hosts()[0]["label"], "Box");

        let shown = client();
        let moved = now(sign_in_with("place", &shown, async |_| {
            lead_to("ssh b");
            given("new of a")
        }));
        assert_eq!(moved, "error");
        assert!(hosts()[0].get("clientToken").is_none(), "{}", hosts());
        // The sign-in on screen is still a's: its password does not go to b.
        assert_eq!(now(sign_in_with("place", &shown, async |_| panic!("the password was sent"))), "error");

        assert_eq!(now(sign_in_with("place", &client(), async |_| given("of b"))), "ok");
        assert_eq!(hosts()[0]["url"], "http://127.0.0.1:4100", "the list keeps the port the user knows");
        assert_eq!(carrier("http://127.0.0.1:4100/", "of b", "{}"), Some(client().base));
        assert_eq!(carrier("http://127.0.0.1:4200/", "of b", "{}"), None);
        UNREADABLE.set(true);
        let refused = now(switch_target("place", &|| true)).err().unwrap();
        assert_eq!((refused.status.as_str(), refused.detail.contains("could not be read")), ("missing", true));
        assert_eq!(carrier("http://127.0.0.1:4100/", "of b", "{}"), None);
        assert_eq!(now(sign_in_with("place", &client_of("http://127.0.0.1:4100"), async |_| panic!("the password was sent"))), "error");
        UNREADABLE.set(false);
        super::disconnect_inner("place");
        connections().lock().unwrap().remove("place");
    }

    #[cfg(unix)]
    fn client_of(url: &str) -> opencode_kit::client::Server {
        opencode_kit::client::Server::anonymous(url)
    }

    #[cfg(unix)]
    #[test]
    fn only_a_process_that_listens_there_itself_holds_the_port() {
        use super::listens;
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let everywhere = std::net::TcpListener::bind("0.0.0.0:0").unwrap();
        let port = |listener: &std::net::TcpListener| listener.local_addr().unwrap().port();
        assert_eq!(listens(std::process::id(), port(&listener), false), Ok(true));
        assert_eq!(listens(std::process::id(), port(&everywhere), false), Ok(false));
        assert_eq!(listens(std::process::id(), port(&everywhere), true), Ok(cfg!(target_os = "linux")));
        assert_eq!(listens(std::os::unix::process::parent_id(), port(&listener), false), Ok(false));
        // What a shared tunnel relies on there: nobody else can hold 127.0.0.1 beside it.
        #[cfg(target_os = "linux")]
        assert!(std::net::TcpListener::bind(("127.0.0.1", port(&everywhere))).is_err());
        let mut other = std::process::Command::new("sleep").arg("60").spawn().unwrap();
        assert_eq!(listens(other.id(), port(&listener), false), Ok(false));
        other.kill().unwrap();
        other.wait().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_port_another_program_took_while_ssh_signs_in_never_becomes_the_tunnel() {
        use super::{Connection, Forward, connections, json, place_of, status_value, watch};
        use std::{process::Command, time::Duration};
        let machine = json!({ "id": "taken", "sshCommand": "ssh box", "remoteOpenchamber": { "mode": "external", "preferredPort": 3000 } });
        let other = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let local_port = other.local_addr().unwrap().port();
        let local_url = format!("http://127.0.0.1:{local_port}");
        connections().lock().unwrap().insert("taken".into(), Connection {
            child: Some(Command::new("sleep").arg("60").spawn().unwrap()),
            place: place_of(&machine).unwrap(),
            generation: 7,
            shared: false,
            session: None,
            started: false,
            fresh: None,
            status: status_value("taken", "forwarding", None, Some(&local_url), Some(local_port), Some(3000)),
            logs: std::sync::Arc::new(std::sync::Mutex::new([format!("debug1: Local forwarding listening on 127.0.0.1 port {local_port}.")].into())),
        });
        let watching = std::thread::spawn(move || {
            watch(Forward { id: "taken".into(), generation: 7, local_port, remote_port: 3000, local_url, shared: false, attempt: 0, resolved: None, prepared: false, password: None, warnings: Vec::new() }, Duration::from_millis(600));
        });
        let status = loop {
            let status = connections().lock().unwrap()["taken"].status.clone();
            if status["phase"] != "forwarding" {
                break status;
            }
            std::thread::sleep(Duration::from_millis(20));
        };
        super::disconnect_inner("taken");
        watching.join().unwrap();
        assert_eq!(status["phase"], "error");
        assert!(status.get("localUrl").is_none());
        connections().lock().unwrap().remove("taken");
    }

    #[cfg(unix)]
    #[test]
    fn a_tunnel_the_user_closed_while_its_port_was_asked_about_stays_closed() {
        use super::{Forward, connections, disconnect_inner, end_tunnel, hold_tunnel, ready_forward_port, status_value};
        let url = "http://127.0.0.1:4100";
        let forward = |id: &str| {
            hold_tunnel(id, "ssh box", url);
            let mut open = connections().lock().unwrap();
            let connection = open.get_mut(id).unwrap();
            connection.status = status_value(id, "forwarding", None, Some(url), Some(4100), Some(3000));
            Forward { id: id.into(), generation: connection.generation, local_port: 4100, remote_port: 3000, local_url: url.into(), shared: false, attempt: 0, resolved: None, prepared: false, password: None, warnings: Vec::new() }
        };
        let phase = |id: &str| connections().lock().unwrap()[id].status["phase"].clone();
        let closed = forward("closed");
        disconnect_inner("closed");
        assert!(!closed.settle(Ok(true), false));
        assert_eq!(phase("closed"), "idle");

        let died = forward("died");
        end_tunnel("died");
        assert!(!died.settle(Ok(true), false));
        assert_eq!((phase("died"), ready_forward_port("died")), ("error".into(), None));

        let hung = forward("hung");
        assert!(hung.settle(Err("lsof did not answer in time".into()), false));
        assert_eq!(phase("hung"), "forwarding");
        assert!(!hung.settle(Err("lsof did not answer in time".into()), true));
        assert_eq!(connections().lock().unwrap()["hung"].status["detail"], "The tunnel did not open in time: lsof did not answer in time");
    }

    #[cfg(unix)]
    #[test]
    fn a_tunnel_that_drops_is_opened_again_once_on_its_own_port() {
        use super::{DesktopSsh, SSH_PROGRAM, SSH_TURN, Value, connections, disconnect_inner, json, open_tunnel};
        use nsh_core::element::{AppDirs, EngineContext};
        use std::{future::Future, os::unix::fs::PermissionsExt, pin::pin, task::{Context, Poll, Waker}, time::{Duration, Instant}};
        let folder = std::env::temp_dir().join(format!("oc-ssh-again-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let (program, down, runs, config) = (folder.join("ssh"), folder.join("refused"), folder.join("runs"), folder.join("config"));
        std::fs::write(&config, "hostname a").unwrap();
        std::fs::write(&program, include_str!("ssh/stand_ssh.py")).unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        // As in the app: only this thread knows the data folder.
        let mut dirs = AppDirs::default();
        dirs.data_dir = Some(folder.join("data"));
        let _engine = EngineContext::default().with(dirs).enter();
        let save = |timeout: u64| DesktopSsh::set_instances(json!({ "instances": [{ "id": "again", "sshCommand": "ssh box", "connectionTimeoutSec": timeout,
            "remoteOpenchamber": { "mode": "external", "preferredPort": 3000 } }] }).to_string()).unwrap();
        save(20);
        let _turn = SSH_TURN.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        *SSH_PROGRAM.lock().unwrap() = Some(program.to_string_lossy().into_owned());

        let status = || connections().lock().unwrap()["again"].status.clone();
        let until = |phase: &str| -> Value {
            let started = Instant::now();
            loop {
                let status = status();
                if status["phase"] == phase {
                    return status;
                }
                assert!(started.elapsed() < Duration::from_secs(30), "waiting for {phase}: {status}");
                std::thread::sleep(Duration::from_millis(5));
            }
        };
        let kill = || {
            let pid = connections().lock().unwrap()["again"].child.as_ref().unwrap().id();
            assert!(std::process::Command::new("kill").args(["-9", &pid.to_string()]).status().unwrap().success());
        };
        let started = || std::fs::read_to_string(&runs).unwrap().lines().count();
        let stays = |phase: &str, count: usize| {
            std::thread::sleep(Duration::from_millis(2500));
            assert_eq!((status()["phase"].as_str(), started()), (Some(phase), count));
        };

        DesktopSsh::connect("again".into()).unwrap();
        let first = until("ready");
        let way = match pin!(open_tunnel("again", &|| true)).as_mut().poll(&mut Context::from_waker(Waker::noop())) {
            Poll::Ready(Ok(way)) => way,
            _ => panic!("the tunnel is up"),
        };

        // Every drop of a ready tunnel gets one try, with the machine as it is saved by then.
        for count in [2, 3] {
            kill();
            let dropped = until("degraded");
            let since = Instant::now();
            assert!(!(way.open)());
            assert_eq!((dropped["detail"].as_str(), dropped["retryAttempt"].as_u64(), dropped["requiresUserAction"].as_bool(), dropped.get("localUrl")),
                (Some("ssh exited. Reconnecting"), Some(1), Some(false), None));
            save(20 + count as u64);
            until("forwarding");
            assert!(since.elapsed() >= Duration::from_millis(1000), "{:?}", since.elapsed());
            let again = until("ready");
            assert_eq!((&again["localUrl"], again["retryAttempt"].as_u64(), started()), (&first["localUrl"], Some(0), count));
            assert!(std::fs::read_to_string(folder.join("calls")).unwrap().contains(&format!("ConnectTimeout={}", 20 + count)));
            assert!((way.open)(), "the windows go on with the address they have");
        }

        // A try that fails is the last one.
        std::fs::write(&down, "box is off").unwrap();
        kill();
        let failed = until("error");
        assert_eq!((failed["detail"].as_str(), failed["retryAttempt"].as_u64(), failed["requiresUserAction"].as_bool()), (Some("box is off"), Some(1), Some(true)));
        stays("error", 3);
        std::fs::remove_file(&down).unwrap();

        // The machine leads elsewhere by now: in the list, edited behind the app, or in ssh's own file.
        let saved = Value::Object(super::read_store().unwrap());
        for (count, elsewhere) in [(4, true), (5, false)] {
            DesktopSsh::connect("again".into()).unwrap();
            until("ready");
            kill();
            until("degraded");
            if elsewhere {
                let mut list = saved.clone();
                list["instances"][0]["sshCommand"] = json!("ssh other");
                super::set_list(list);
            } else {
                std::fs::write(&config, "hostname b").unwrap();
            }
            assert_eq!(until("error")["detail"], "Could not confirm that this is still the same machine. Connect again");
            assert!(super::ready_forward_port("again").is_none());
            stays("error", count);
            super::set_list(saved.clone());
        }

        // The user disconnects during the wait.
        DesktopSsh::connect("again".into()).unwrap();
        until("ready");
        kill();
        until("degraded");
        DesktopSsh::disconnect("again".into());
        stays("idle", 6);

        // Another program takes the port during the wait: it is told nothing.
        DesktopSsh::connect("again".into()).unwrap();
        let port = until("ready")["localPort"].as_u64().unwrap() as u16;
        kill();
        until("degraded");
        let stranger = std::net::TcpListener::bind(("127.0.0.1", port)).unwrap();
        let taken = until("error");
        assert_eq!((taken["detail"].clone(), taken["requiresUserAction"].as_bool()), (json!(format!("Port {port} is already in use by another program")), Some(true)));
        stays("error", 7);
        stranger.set_nonblocking(true).unwrap();
        assert!(stranger.accept().is_err());

        disconnect_inner("again");
        connections().lock().unwrap().remove("again");
        *SSH_PROGRAM.lock().unwrap() = None;
        std::fs::remove_dir_all(&folder).unwrap();
    }

    /// A machine whose ssh is a program of the test, steered by files in `folder` (`stand_ssh.py`).
    #[cfg(unix)]
    struct Stand {
        id: &'static str,
        folder: std::path::PathBuf,
        _turn: std::sync::MutexGuard<'static, ()>,
    }

    #[cfg(unix)]
    impl Stand {
        fn new(id: &'static str) -> Self {
            use std::os::unix::fs::PermissionsExt;
            let turn = super::SSH_TURN.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            let folder = std::env::temp_dir().join(format!("oc-ssh-{id}-{}", std::process::id()));
            std::fs::create_dir_all(folder.join("data")).unwrap();
            let program = folder.join("ssh");
            std::fs::write(&program, include_str!("ssh/stand_ssh.py")).unwrap();
            std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
            *super::SSH_PROGRAM.lock().unwrap() = Some(program.to_string_lossy().into_owned());
            Self { id, folder, _turn: turn }
        }

        /// The app's data folder, known to the calling thread while this is held.
        fn enter(&self) -> impl Sized + use<> {
            let mut dirs = nsh_core::element::AppDirs::default();
            dirs.data_dir = Some(self.folder.join("data"));
            nsh_core::element::EngineContext::default().with(dirs).enter()
        }

        fn save(&self, bind_host: &str) {
            use super::json;
            super::DesktopSsh::set_instances(json!({ "instances": [{ "id": self.id, "sshCommand": "ssh box", "localForward": { "bindHost": bind_host },
                "remoteOpenchamber": { "mode": "external", "preferredPort": 3000 } }] }).to_string()).unwrap();
        }

        fn policy(&self, policy: &str) {
            std::fs::write(self.folder.join("data/policy.json"), policy).unwrap();
        }

        fn put(&self, name: &str) {
            std::fs::write(self.folder.join(name), "").unwrap();
        }

        fn gate(&self, call: &str) {
            std::fs::write(self.folder.join("gate"), call).unwrap();
        }

        fn remove(&self, name: &str) {
            std::fs::remove_file(self.folder.join(name)).unwrap();
        }

        fn until(&self, phase: &str) -> super::Value {
            let started = std::time::Instant::now();
            loop {
                let status = super::connections().lock().unwrap()[self.id].status.clone();
                if status["phase"] == phase {
                    return status;
                }
                assert!(started.elapsed() < std::time::Duration::from_secs(30), "waiting for {phase}: {status}");
                std::thread::sleep(std::time::Duration::from_millis(5));
            }
        }

        fn open(&self) -> u16 {
            super::DesktopSsh::connect(self.id.into()).unwrap();
            self.until("ready")["localPort"].as_u64().unwrap() as u16
        }

        /// ssh dies; returns in the wait before the next try.
        fn drop_tunnel(&self) {
            let pid = super::connections().lock().unwrap()[self.id].child.as_ref().unwrap().id();
            assert!(std::process::Command::new("kill").args(["-9", &pid.to_string()]).status().unwrap().success());
            self.until("degraded");
        }

        /// Waits until the held call runs.
        fn asked(&self) {
            let since = std::time::Instant::now();
            while !self.folder.join("asked").exists() {
                assert!(since.elapsed() < std::time::Duration::from_secs(20), "ssh was not run");
                std::thread::sleep(std::time::Duration::from_millis(5));
            }
        }

        /// Where the tunnels started so far listen.
        fn runs(&self) -> Vec<Vec<String>> {
            std::fs::read_to_string(self.folder.join("runs")).unwrap().lines().map(|line| {
                let words: Vec<&str> = line.split(' ').collect();
                words.windows(2).filter(|pair| pair[0] == "-L").map(|pair| pair[1].split(':').next().unwrap().to_owned()).collect()
            }).collect()
        }
    }

    #[cfg(unix)]
    impl Drop for Stand {
        fn drop(&mut self) {
            super::disconnect_inner(self.id);
            if let Ok(mut open) = super::connections().lock() {
                open.remove(self.id);
            }
            *super::SSH_PROGRAM.lock().unwrap() = None;
            let _ = std::fs::remove_dir_all(&self.folder);
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_port_taken_after_it_was_found_free_ends_the_try() {
        for (bind_host, held) in [("127.0.0.1", "127.0.0.1"), ("0.0.0.0", if cfg!(target_os = "linux") { "0.0.0.0" } else { "127.0.0.1" })] {
            let stand = Stand::new("raced");
            let _engine = stand.enter();
            stand.save(bind_host);
            let port = stand.open();
            stand.gate("forward");
            stand.drop_tunnel();
            stand.asked();
            let stranger = std::net::TcpListener::bind(("127.0.0.1", port)).unwrap();
            stand.put("go");
            let failed = stand.until("error");
            assert_eq!((failed["detail"].clone(), failed["requiresUserAction"].as_bool(), failed.get("localUrl")),
                (super::json!(format!("bind [{held}]:{port}: Address already in use")), Some(true), None));
            assert_eq!(stand.runs().len(), 2, "ssh was started and could not listen");
            assert!(super::ready_forward_port("raced").is_none());
            stranger.set_nonblocking(true).unwrap();
            assert!(stranger.accept().is_err(), "the other program was asked for something");
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_machine_ssh_does_not_name_is_not_connected_again() {
        const DOUBT: &str = "Could not confirm that this is still the same machine. Connect again";
        let stand = Stand::new("unnamed");
        let _engine = stand.enter();
        stand.save("127.0.0.1");
        stand.open();
        stand.put("mute");
        stand.drop_tunnel();
        assert_eq!(stand.until("error")["detail"], DOUBT);
        // Nor when it was not told at the connect: nothing says where that one led.
        stand.open();
        stand.remove("mute");
        stand.drop_tunnel();
        assert_eq!(stand.until("error")["detail"], DOUBT);
        assert_eq!(stand.runs().len(), 2);
    }

    #[cfg(unix)]
    #[test]
    fn a_policy_that_came_meanwhile_holds_for_the_try() {
        let stand = Stand::new("policy");
        let _engine = stand.enter();
        stand.save("0.0.0.0");
        let shared: &[&str] = if cfg!(target_os = "linux") { &["0.0.0.0"] } else { &["127.0.0.1", "0.0.0.0"] };
        let port = stand.open();
        // Opened again as it was, for other devices too.
        stand.drop_tunnel();
        assert_eq!(stand.until("ready")["localPort"], port);
        // The network is closed by the policy.
        stand.policy(r#"{ "enterpriseMode": true, "remoteMachines": true }"#);
        stand.drop_tunnel();
        assert_eq!(stand.until("ready")["localPort"], port);
        assert_eq!(stand.runs(), [shared, shared, &["127.0.0.1"]]);
        // Other machines are, too; a policy that cannot be read closes them as well.
        for policy in [r#"{ "enterpriseMode": true, "remoteMachines": false }"#, "{"] {
            stand.policy(policy);
            stand.drop_tunnel();
            assert_eq!(stand.until("error")["detail"], super::enterprise::REFUSAL);
            assert_eq!(super::DesktopSsh::connect("policy".into()), Err(super::enterprise::REFUSAL.into()));
            stand.policy("{}");
            stand.open();
        }
        assert_eq!(stand.runs().len(), 5);
    }

    /// The quit ends every tunnel of the process, so this test has one of its own.
    #[cfg(unix)]
    #[test]
    fn quitting_during_the_wait_opens_nothing_again() {
        const ALONE: &str = "OC_TEST_SSH_QUIT";
        if std::env::var_os(ALONE).is_none() {
            let name = "ssh::tests::quitting_during_the_wait_opens_nothing_again";
            let ran = std::process::Command::new(std::env::current_exe().unwrap()).args(["--exact", name]).env(ALONE, "1").output().unwrap();
            let said = String::from_utf8_lossy(&ran.stdout);
            assert!(ran.status.success() && said.contains("1 passed"), "{said}{}", String::from_utf8_lossy(&ran.stderr));
            return;
        }
        use std::{future::Future, pin::pin, task::{Context, Poll, Waker}, time::Duration};
        let quit = || {
            let mut ending = pin!(super::DesktopSsh::shutdown_all());
            while ending.as_mut().poll(&mut Context::from_waker(Waker::noop())) != Poll::Ready(Ok(())) {
                std::thread::sleep(Duration::from_millis(5));
            }
        };
        let stand = Stand::new("quit");
        let _engine = stand.enter();
        stand.save("127.0.0.1");
        stand.open();
        stand.drop_tunnel();
        quit();
        std::thread::sleep(Duration::from_millis(2500));
        assert_eq!(stand.runs().len(), 1);
        // The app quits while the try is about to start its ssh.
        stand.open();
        stand.gate("-G");
        stand.drop_tunnel();
        stand.asked();
        quit();
        stand.put("go");
        std::thread::sleep(Duration::from_millis(1000));
        assert_eq!(stand.runs().len(), 2);
        assert!(super::connections().lock().unwrap().is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn a_program_that_does_not_answer_is_not_waited_for() {
        use super::answer_of;
        use std::{process::Command, time::{Duration, Instant}};
        let started = Instant::now();
        assert_eq!(answer_of(Command::new("sleep").arg("30"), Duration::from_millis(100)), Err("sleep did not answer in time".into()));
        assert!(started.elapsed() < Duration::from_secs(10));
        assert_eq!(answer_of(Command::new("echo").arg("a"), Duration::from_secs(10)), Ok((true, "a\n".into())));
    }

    #[test]
    fn a_list_of_another_shape_is_not_an_empty_one() {
        use super::{DesktopSsh, read_list};
        for broken in ["", "[]", r#"{"instances":{}}"#, r#"{"instances":null}"#] {
            assert!(read_list(broken.as_bytes()).is_none(), "{broken}");
        }
        assert!(read_list(br#"{"instances":[]}"#).is_some());
        assert!(DesktopSsh::set_instances(r#"{"machines":[]}"#.into()).is_err());
    }

    #[test]
    fn the_hosts_of_the_ssh_configs_are_listed_once_and_by_name() {
        let home = std::env::temp_dir().join(format!("ssh-hosts-{}", std::process::id()));
        std::fs::create_dir_all(home.join(".ssh/with space")).unwrap();
        std::fs::create_dir_all(home.join("etc/extra.d")).unwrap();
        let write = |file: &str, text: &str| std::fs::write(home.join(file), text).unwrap();
        write(".ssh/config", "Include \"~/.ssh/with space/quoted\" # work\nHost zeta Beta !gone # Host note\nInclude ~/etc/ssh_config\nHost zeta\nHost *\n  Port 22\nHost box-*\n");
        write(".ssh/with space/quoted", "Host quoted\n");
        write("etc/ssh_config", "Include extra.d/*\nHost *\nHost beta zeta\n");
        std::fs::write(home.join("etc/extra.d/one"), b"# caf\xe9\nHost system\n").unwrap();
        let hosts = super::config_hosts(&home, &home.join("etc/ssh_config"));
        std::fs::remove_dir_all(&home).unwrap();
        let seen: Vec<_> = hosts.iter().map(|host| (host["host"].as_str().unwrap(), host["pattern"].as_bool().unwrap())).collect();
        assert_eq!(seen, [("Beta", false), ("beta", false), ("box-*", true), ("quoted", false), ("system", false), ("zeta", false)]);
        assert!(std::path::Path::new(hosts[5]["source"].as_str().unwrap()).ends_with(".ssh/config"), "the user's own file comes first");
    }

    #[test]
    fn the_users_options_and_config_do_not_change_what_the_tunnel_relies_on() {
        use super::{can_stay, tunnel_args};
        let config = std::env::temp_dir().join(format!("oc-ssh-config-{}", std::process::id()));
        let forks = if can_stay() { "  ForkAfterAuthentication yes\n" } else { "" };
        std::fs::write(&config, format!("Host *\n  ControlMaster auto\n  ControlPath /tmp/oc-%C\n  ExitOnForwardFailure no\n{forks}")).unwrap();
        let typed = format!("ssh -F {} -oExitOnForwardFailure=no -o ExitOnForwardFailure=no -p 2200 box", config.display());
        let args = tunnel_args(&parse_ssh_command(&typed).unwrap(), 9, 4100, 3000, true, can_stay());
        let forwards = |args: &[String]| args.windows(2).filter(|pair| pair[0] == "-L").map(|pair| pair[1].clone()).collect::<Vec<_>>();
        let both = ["127.0.0.1:4100:127.0.0.1:3000", "0.0.0.0:4100:127.0.0.1:3000"];
        assert_eq!(forwards(&args), if cfg!(target_os = "linux") { &both[1..] } else { &both });
        assert_eq!(forwards(&tunnel_args(&parse_ssh_command("ssh box").unwrap(), 9, 4100, 3000, false, false)), ["127.0.0.1:4100:127.0.0.1:3000"]);
        let read = std::process::Command::new("ssh").arg("-G").args(&args).output().unwrap();
        std::fs::remove_file(&config).unwrap();
        let read = String::from_utf8_lossy(&read.stdout).to_lowercase();
        let has = |line: &str| read.lines().any(|read| read == line);
        assert!(has("exitonforwardfailure yes") && has("controlmaster false") && has("batchmode no") && has("port 2200"), "{read}");
        assert!(!read.contains("controlpath /") && !has("forkafterauthentication yes"), "{read}");
    }

    #[test]
    fn takes_the_options_electron_takes() {
        assert_eq!(
            parse_ssh_command("ssh -p 2222 -i ~/.ssh/id -o ServerAliveInterval=30 user@box").unwrap(),
            SshCommand {
                destination: "user@box".into(),
                args: vec![
                    "-p".into(),
                    "2222".into(),
                    "-i".into(),
                    "~/.ssh/id".into(),
                    "-o".into(),
                    "ServerAliveInterval=30".into()
                ]
            }
        );
        assert_eq!(parse_ssh_command("box").unwrap().destination, "box");
    }

    #[test]
    fn refuses_what_could_take_over_the_connection() {
        for bad in [
            "ssh -o ProxyCommand=evil box",
            "ssh -oControlMaster=yes box",
            "ssh -N box",
            "ssh -f box",
            "ssh box uname",
            "ssh",
            "ssh -Z box",
            "ssh 'box",
        ] {
            assert!(parse_ssh_command(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn an_address_ssh_could_not_listen_on_is_the_reason_shown() {
        use super::why_it_ended;
        let said = |lines: &[&str]| why_it_ended(lines.iter().map(|line| line.to_string()).collect::<Vec<_>>().iter());
        let taken = ["ssh -N box", "bind [0.0.0.0]:4100: Address already in use", "Could not request local forwarding."];
        assert_eq!(said(&taken).as_deref(), Some(taken[1]));
        assert_eq!(said(&["ssh -N box", "ssh: Could not resolve hostname box"]).as_deref(), Some("ssh: Could not resolve hostname box"));
        assert_eq!(said(&["ssh -N box"]), None);
        assert_eq!(said(&["ssh -N box", "Connection reset", "ssh -N box"]), None);
    }

    #[test]
    fn matches_include_globs() {
        assert!(glob_match("*.conf", "work.conf"));
        assert!(glob_match("host-?", "host-a"));
        assert!(!glob_match("*.conf", "work.txt"));
    }
}
