//! SSH machines (`desktop_ssh_*`): an OpenChamber server on another machine
//! reached through an SSH tunnel to a local port. The SSH command the user
//! typed is checked here with the Electron app's rules (`parseSshCommand` in
//! `ssh-manager.mjs`): only the options that cannot take over the connection
//! or run local commands of ours, no `ControlMaster`, `ProxyCommand` or
//! `BatchMode` of the user's. The tunnel is `ssh -N -L` to the server's port
//! on the other machine (`external` mode: the server already runs there);
//! starting or installing the server over SSH (`managed`) and password
//! prompts are not built yet and say so. Every connection answers to the
//! enterprise policy's `remoteMachines`.

use std::{
    collections::{HashMap, VecDeque},
    io::{BufRead, BufReader},
    net::{SocketAddr, TcpListener, TcpStream},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use nsh_core::prelude::*;
use serde_json::{Map, Value, json};

use crate::hosts::enterprise;

mod editor;

const STORE: &str = "desktop-ssh.json";
const MAX_LOG_LINES: usize = 1200;
const DEFAULT_TIMEOUT_SEC: u64 = 60;

static NEXT_GENERATION: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

struct Connection {
    child: Option<Child>,
    /// The checked command the tunnel runs (Electron's `connectedSshParsed`).
    parsed: Option<SshCommand>,
    /// Which connect this is: a reconnect, even on the same port, is
    /// another one (Electron compares the parsed object).
    generation: u64,
    status: Value,
    logs: Arc<Mutex<VecDeque<String>>>,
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
        let instances = input.get("instances").and_then(Value::as_array).cloned().unwrap_or_default();
        let mut stored = Vec::new();
        for instance in &instances {
            stored.push(stored_instance(instance)?);
        }
        let mut store = read_store()?;
        store.insert("instances".into(), Value::Array(stored));
        write_store(&store)
    }

    /// `Host` entries of `~/.ssh/config` and the files it includes (JSON
    /// list of `{ host, pattern, source, sshCommand }`).
    pub fn import_hosts() -> Result<String, String> {
        let home = home_dir().ok_or("No home folder")?;
        let mut candidates = Vec::new();
        let mut seen = std::collections::HashSet::new();
        read_ssh_config(&home.join(".ssh").join("config"), &home, 0, &mut candidates, &mut seen);
        Ok(Value::Array(candidates).to_string())
    }

    /// Opens the tunnel of instance `id`; resolves once it is started, its
    /// progress is in `status`.
    pub fn connect(id: String) -> Result<(), String> {
        if enterprise::remote_machines_blocked() {
            return Err(enterprise::REFUSAL.into());
        }
        let store = read_store()?;
        let instance = store
            .get("instances")
            .and_then(Value::as_array)
            .and_then(|list| list.iter().find(|entry| entry.get("id").and_then(Value::as_str) == Some(id.as_str())))
            .cloned()
            .ok_or("SSH machine not found")?;
        disconnect_inner(&id);
        let parsed = parse_ssh_command(instance.get("sshCommand").and_then(Value::as_str).unwrap_or_default())?;
        let remote = instance.get("remoteOpenchamber").cloned().unwrap_or(Value::Null);
        if remote.get("mode").and_then(Value::as_str) != Some("external") {
            return Err("Starting OpenChamber over SSH is not available in this build yet: choose an already running server (external)".into());
        }
        if instance.pointer("/auth/sshPassword/enabled").and_then(Value::as_bool) == Some(true) {
            return Err("SSH passwords are not available in this build yet: use a key or an agent".into());
        }
        let remote_port = remote
            .get("preferredPort")
            .and_then(Value::as_u64)
            .filter(|port| (1..=65535).contains(port))
            .ok_or("Set the server's port on the other machine")?;
        let bind = match instance.pointer("/localForward/bindHost").and_then(Value::as_str) {
            Some("localhost") => "localhost",
            Some("0.0.0.0") if !enterprise::network_access_blocked() => "0.0.0.0",
            _ => "127.0.0.1",
        };
        let preferred = instance
            .pointer("/localForward/preferredLocalPort")
            .and_then(Value::as_u64)
            .filter(|port| (1024..=65535).contains(port));
        let local_port = preferred
            .filter(|port| port_free(bind, *port as u16))
            .map(|port| port as u16)
            .or_else(free_port)
            .ok_or("No free local port")?;
        let timeout =
            instance.get("connectionTimeoutSec").and_then(Value::as_u64).unwrap_or(DEFAULT_TIMEOUT_SEC).clamp(5, 600);

        let mut args = parsed.args.clone();
        args.extend([
            "-N".to_owned(),
            "-o".into(),
            "ExitOnForwardFailure=yes".into(),
            "-o".into(),
            "BatchMode=yes".into(),
            "-o".into(),
            format!("ConnectTimeout={timeout}"),
            "-L".into(),
            format!("{bind}:{local_port}:127.0.0.1:{remote_port}"),
            parsed.destination.clone(),
        ]);
        let mut command = Command::new("ssh");
        command.args(&args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000);
        }
        let mut child = command.spawn().map_err(|error| format!("ssh could not start: {error}"))?;
        let logs: Arc<Mutex<VecDeque<String>>> = Arc::default();
        if let Some(stderr) = child.stderr.take() {
            let logs = logs.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                    push_log(&logs, line);
                }
            });
        }
        push_log(&logs, format!("ssh {}", args.join(" ")));
        let local_url = format!("http://127.0.0.1:{local_port}");
        let status = status_value(&id, "forwarding", None, Some(&local_url), Some(local_port), Some(remote_port));
        connections().lock().map_err(|_| "ssh: lock poisoned")?.insert(
            id.clone(),
            Connection {
                child: Some(child),
                parsed: Some(parsed.clone()),
                generation: NEXT_GENERATION.fetch_add(1, std::sync::atomic::Ordering::Relaxed),
                status,
                logs,
            },
        );
        std::thread::spawn(move || watch(id, local_port, remote_port, local_url, Duration::from_secs(timeout)));
        Ok(())
    }

    /// Closes the tunnel of instance `id`.
    pub fn disconnect(id: String) {
        disconnect_inner(&id);
    }

    /// Stops and reaps the SSH children owned by this app.
    pub async fn shutdown_all() -> Result<(), String> {
        let children: Vec<_> = connections()
            .lock()
            .map_err(|_| "ssh: lock poisoned")?
            .drain()
            .filter_map(|(_, connection)| connection.child)
            .collect();
        let (send, receive) = tokio::sync::oneshot::channel();
        std::thread::spawn(move || {
            for mut child in children {
                let _ = child.kill();
                let _ = child.wait();
            }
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
    /// VS Code Insiders, Zed) for `project_path` on the SSH machine whose
    /// ready tunnel serves `local_url` (the window's runtime). JSON `{ url }`
    /// or Electron's `{ opened: false, reason, settings }`.
    pub async fn editor_link(local_url: String, app_id: String, project_path: String) -> String {
        let serving = move || {
            connections().lock().ok().and_then(|connections| {
                connections
                    .values()
                    .find(|c| {
                        c.status.get("phase").and_then(Value::as_str) == Some("ready")
                            && c.status.get("localUrl").and_then(Value::as_str) == Some(local_url.trim_end_matches('/'))
                    })
                    .and_then(|c| Some((c.generation, c.parsed.clone()?)))
            })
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

/// The local port of SSH machine `id`'s tunnel when it is ready (the
/// server's `sshForward.open`, Electron's `readyForwardPort`).
pub(crate) fn ready_forward_port(id: &str) -> Option<u16> {
    let connections = connections().lock().ok()?;
    let status = &connections.get(id)?.status;
    if status.get("phase").and_then(Value::as_str) != Some("ready") {
        return None;
    }
    status.get("localPort").and_then(Value::as_u64).and_then(|port| u16::try_from(port).ok())
}

fn watch(id: String, local_port: u16, remote_port: u64, local_url: String, timeout: Duration) {
    let started = Instant::now();
    let address = SocketAddr::from(([127, 0, 0, 1], local_port));
    loop {
        std::thread::sleep(Duration::from_millis(500));
        let Ok(mut open) = connections().lock() else { return };
        let Some(connection) = open.get_mut(&id) else { return };
        let exited = connection.child.as_mut().map(|child| child.try_wait().ok().flatten().is_some()).unwrap_or(true);
        if exited {
            let detail = connection.logs.lock().ok().and_then(|logs| logs.back().cloned());
            connection.status =
                status_value(&id, "error", detail.as_deref().or(Some("ssh exited")), None, None, Some(remote_port));
            connection.child = None;
            return;
        }
        let ready = connection.status.get("phase").and_then(Value::as_str) == Some("ready");
        drop(open);
        if !ready && TcpStream::connect_timeout(&address, Duration::from_millis(300)).is_ok() {
            if let Ok(mut connections) = connections().lock()
                && let Some(connection) = connections.get_mut(&id)
            {
                connection.status =
                    status_value(&id, "ready", None, Some(&local_url), Some(local_port), Some(remote_port));
            }
        } else if !ready && started.elapsed() > timeout {
            disconnect_inner(&id);
            if let Ok(mut connections) = connections().lock()
                && let Some(connection) = connections.get_mut(&id)
            {
                connection.status =
                    status_value(&id, "error", Some("The tunnel did not open in time"), None, None, Some(remote_port));
            }
            return;
        }
    }
}

fn disconnect_inner(id: &str) {
    let Ok(mut connections) = connections().lock() else { return };
    if let Some(connection) = connections.get_mut(id) {
        if let Some(mut child) = connection.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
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

fn port_free(bind: &str, port: u16) -> bool {
    let host = if bind == "localhost" { "127.0.0.1" } else { bind };
    TcpListener::bind((host, port)).is_ok()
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

fn read_ssh_config(
    path: &std::path::Path,
    home: &std::path::Path,
    depth: u32,
    out: &mut Vec<Value>,
    seen: &mut std::collections::HashSet<std::path::PathBuf>,
) {
    if depth > 8 || !seen.insert(path.to_path_buf()) {
        return;
    }
    let Ok(text) = std::fs::read_to_string(path) else { return };
    let base = home.join(".ssh");
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let (key, rest) = line.split_once(|c: char| c.is_whitespace() || c == '=').unwrap_or((line, ""));
        let values = rest.trim().trim_start_matches('=').trim();
        match key.to_ascii_lowercase().as_str() {
            "include" => {
                for token in values.split_whitespace() {
                    for included in expand_include(token, &base, home) {
                        read_ssh_config(&included, home, depth + 1, out, seen);
                    }
                }
            }
            "host" => {
                for host in values.split_whitespace() {
                    if host.starts_with('!') {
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

fn read_store() -> Result<Map<String, Value>, String> {
    let path = store_path()?;
    match std::fs::read(&path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| format!("{} is not valid JSON", path.display())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Map::new()),
        Err(error) => Err(format!("The SSH machines could not be read: {error}")),
    }
}

fn write_store(store: &Map<String, Value>) -> Result<(), String> {
    crate::hosts::write_private(&store_path()?, &serde_json::to_vec_pretty(store).map_err(|error| error.to_string())?)
}

#[cfg(test)]
mod tests {
    use super::{SshCommand, glob_match, parse_ssh_command};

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
    fn matches_include_globs() {
        assert!(glob_match("*.conf", "work.conf"));
        assert!(glob_match("host-?", "host-a"));
        assert!(!glob_match("*.conf", "work.txt"));
    }
}
