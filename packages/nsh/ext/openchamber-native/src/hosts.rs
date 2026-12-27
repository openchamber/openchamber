//! The desktop's saved machines (`desktop_hosts_*`): other OpenChamber
//! servers the app can connect to, with their client tokens. The list lives
//! in the app's data folder, readable by the user only; the tokens never
//! leave Rust except to the bridge that asked for the list. Every command
//! that reaches another machine answers to the enterprise policy's
//! `remoteMachines` here, as the Electron main process's
//! `remote-hosts-policy.mjs` does: an unreadable policy blocks (fail closed).

use std::{
    future::Future,
    path::PathBuf,
    pin::pin,
    task::Poll,
    time::{Duration, Instant},
};

use nsh_core::{platform::{HttpCache, HttpRequest}, prelude::*};
use serde_json::{Map, Value, json};

use crate::{ssh::Way, sync::switch::{SwitchOutcome, Target}};
use opencode_kit::client::Server;

const LOCAL_HOST_ID: &str = "local";
const STORE: &str = "desktop-hosts.json";
const INSTALL_ID: &str = "desktop-install-id";
/// On the entry of an SSH machine: where it led when it gave its token. The entry's address is a port
/// of this Mac, so without its machine it leads nowhere.
const SSH_PLACE: &str = "sshPlace";
/// On an entry whose address is this Mac and that is no SSH machine: its credentials were given for
/// that address itself. Earlier builds did not say so, and theirs may be of a lost SSH machine.
const OWN_ADDRESS: &str = "ownAddress";
const SWITCH_PROBE: Duration = Duration::from_secs(10);

/// The saved machines and the app's own install identity.
#[module]
pub struct DesktopHosts;

#[module]
impl DesktopHosts {
    /// The saved machines as `desktop_hosts_get` answers them, as JSON:
    /// `{ hosts, defaultHostId, initialHostChoiceCompleted, remoteMachinesBlocked }`.
    /// While the policy blocks other machines the default is this machine.
    pub fn get() -> Result<String, String> {
        let store = read_store()?;
        let blocked = enterprise::remote_machines_blocked();
        let default = if blocked {
            Value::String(LOCAL_HOST_ID.into())
        } else {
            store.get("defaultHostId").cloned().unwrap_or(Value::Null)
        };
        let mut hosts = store.get("hosts").cloned().unwrap_or(json!([]));
        for host in hosts.as_array_mut().into_iter().flatten().filter_map(Value::as_object_mut) {
            host.remove(SSH_PLACE);
            host.remove(OWN_ADDRESS);
        }
        Ok(json!({
            "hosts": hosts,
            "defaultHostId": default,
            "initialHostChoiceCompleted": store.get("initialHostChoiceCompleted").cloned().unwrap_or(Value::Bool(false)),
            "remoteMachinesBlocked": blocked,
        })
        .to_string())
    }

    /// Saves one machine (JSON), sanitized as the Electron app's `buildStoredHostEntry`, and leaves the
    /// others as they are now: the caller's copy of the list may be old. It becomes the default when
    /// there is none yet.
    pub fn save_host(host: String) -> Result<(), String> {
        let host: Value = serde_json::from_str(&host).map_err(|_| "Invalid host".to_owned())?;
        let mut host = stored_host(&host).ok_or("Invalid host")?;
        let id = host["id"].clone();
        let mut store = read_store()?;
        mark_own_address(&mut host);
        let hosts = store.entry("hosts").or_insert_with(|| json!([])).as_array_mut().ok_or("Invalid hosts configuration")?;
        match hosts.iter_mut().find(|saved| saved.get("id") == Some(&id)) {
            Some(saved) => {
                // Credentials the caller changed were not given by that SSH machine.
                if let Some(at) = saved.get(SSH_PLACE) {
                    let same = Credentials::of(saved) == Credentials::of(&host);
                    host[SSH_PLACE] = if same { at.clone() } else { json!("") };
                }
                *saved = host;
            }
            None => hosts.insert(0, host),
        }
        if text(store.get("defaultHostId")).is_none() {
            store.insert("defaultHostId".into(), if enterprise::remote_machines_blocked() { json!(LOCAL_HOST_ID) } else { id });
        }
        store.insert("initialHostChoiceCompleted".into(), Value::Bool(true));
        write_store(&store)
    }

    /// Forgets machine `id` with its credentials and leaves the others as they are now.
    pub fn remove_host(id: String) -> Result<(), String> {
        let mut store = read_store()?;
        if let Some(hosts) = store.get_mut("hosts").and_then(Value::as_array_mut) {
            hosts.retain(|host| host.get("id").and_then(Value::as_str) != Some(id.as_str()));
        }
        if text(store.get("defaultHostId")).as_deref() == Some(id.as_str()) {
            store.insert("defaultHostId".into(), json!(LOCAL_HOST_ID));
        }
        write_store(&store)
    }

    /// Makes machine `id` the one the app opens with, this machine without one.
    pub fn set_default(id: Option<String>) -> Result<(), String> {
        let mut store = read_store()?;
        let id = if enterprise::remote_machines_blocked() { Some(LOCAL_HOST_ID.to_owned()) } else { id };
        store.insert("defaultHostId".into(), id.map(Value::String).unwrap_or(Value::Null));
        write_store(&store)
    }

    /// The local client token saved with the machines, `""` without one.
    pub fn local_client_token() -> Result<String, String> {
        Ok(read_store()?.get("localClientToken").and_then(Value::as_str).unwrap_or_default().to_owned())
    }

    /// This install's identity: the saved one, else `candidate` (a UUID the
    /// caller made), saved for every later call.
    pub fn install_id(candidate: String) -> Result<String, String> {
        let path = data_path(INSTALL_ID)?;
        if let Ok(saved) = std::fs::read_to_string(&path)
            && !saved.trim().is_empty()
        {
            return Ok(saved.trim().to_owned());
        }
        let candidate = candidate.trim();
        if candidate.len() < 16 || !candidate.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
            return Err("Invalid install id".into());
        }
        write_private(&path, candidate.as_bytes())?;
        Ok(candidate.to_owned())
    }

    /// Whether the enterprise policy turns other machines off.
    pub fn remote_machines_blocked() -> bool {
        enterprise::remote_machines_blocked()
    }

    /// `desktop_host_probe`: whether `url` is an OpenChamber server this app
    /// can use, as the Electron app's `probeElectronHostWithDeadline`
    /// classifies it, within `timeout_ms`. JSON `{ status, latencyMs }`.
    pub async fn probe(
        url: String,
        client_token: String,
        request_headers: String,
        expected_server_id: String,
        timeout_ms: u32,
    ) -> Result<String, String> {
        if enterprise::remote_machines_blocked() {
            return Ok(json!({ "status": "unreachable", "latencyMs": 0 }).to_string());
        }
        let started = Instant::now();
        let deadline = Duration::from_millis(u64::from(timeout_ms));
        let status =
            match with_deadline(probe_status(&url, &client_token, &request_headers, &expected_server_id), deadline)
                .await
            {
                Some(status) => status,
                None => "unreachable",
            };
        Ok(json!({ "status": status, "latencyMs": started.elapsed().as_millis() as u64 }).to_string())
    }

    /// `desktop_remote_password_login`: signs in to `url` with `password`
    /// and asks the server for a client token for this install. JSON
    /// `{ ok: true, token, serverId }`, the id `null` when the server gave none, or `{ ok: false, status }`.
    pub async fn password_login(
        url: String,
        password: String,
        trust_device: bool,
        request_headers: String,
        install_id: String,
    ) -> Result<String, String> {
        if enterprise::remote_machines_blocked() {
            return Err(enterprise::REFUSAL.into());
        }
        let base = normalize_host_url(&url).ok_or("Invalid URL")?;
        if password.is_empty() {
            return Err("Password is required".into());
        }
        let body = json!({
            "password": password,
            "trustDevice": trust_device,
            "issueClientToken": true,
            "clientLabel": "OpenChamber Desktop",
            "clientKind": "desktop",
            "dedupeKey": format!("desktop:{}", install_id.trim()),
        });
        let mut request = HttpRequest::post(join(&base, "/auth/session"), body.to_string().into_bytes());
        request.headers = headers(&request_headers, "");
        request.headers.push(("Content-Type".into(), "application/json".into()));
        request.follow_redirects = false;
        request.cache = HttpCache::NoStore;
        let response = with_deadline(fetch(request), Duration::from_secs(10))
            .await
            .ok_or("Sign-in timed out")?
            .map_err(|_| "Sign-in failed")?;
        if !response.ok() {
            return Ok(json!({ "ok": false, "status": response.status() }).to_string());
        }
        let payload = serde_json::from_slice::<Value>(&response.body).unwrap_or(Value::Null);
        Ok(match text(payload.get("clientToken")) {
            Some(token) => json!({ "ok": true, "token": token, "serverId": text(payload.get("serverId")) }),
            None => json!({ "ok": false, "status": 401 }),
        }
        .to_string())
    }

    /// `desktop_host_update_server`: asks the saved machine `host_id` to
    /// update its server. JSON `{ status: "started" | "auth" | "failed", error }`.
    pub async fn update_server(host_id: String) -> Result<String, String> {
        if enterprise::remote_machines_blocked() {
            return Err(enterprise::REFUSAL.into());
        }
        let Some((base, credentials)) = update_target(&host_id) else {
            return Ok(json!({ "status": "failed", "error": null }).to_string());
        };
        // Another server may have taken the address since.
        if !credentials.server_id.is_empty() {
            let reported = with_deadline(reported_server_id(&base, &credentials.headers), SWITCH_PROBE).await;
            if !matches!(reported, Some(Ok(Some(id))) if id == credentials.server_id) {
                return Ok(json!({ "status": "failed", "error": null }).to_string());
            }
        }
        let mut request = HttpRequest::post(join(&base, "/api/openchamber/update-install"), b"{}".to_vec());
        request.cache = HttpCache::NoStore;
        request.headers = headers(&credentials.headers, &credentials.token);
        request.headers.push(("Content-Type".into(), "application/json".into()));
        request.follow_redirects = false;
        let Some(Ok(response)) = with_deadline(fetch(request), Duration::from_secs(30)).await else {
            return Ok(json!({ "status": "failed", "error": null }).to_string());
        };
        let status = response.status();
        let payload = serde_json::from_slice::<Value>(&response.body).unwrap_or(Value::Null);
        Ok(if status == 401 || status == 403 {
            json!({ "status": "auth" })
        } else if response.ok() && payload.get("success") == Some(&Value::Bool(true)) {
            json!({ "status": "started" })
        } else {
            json!({ "status": "failed", "error": text(payload.get("error")) })
        }
        .to_string())
    }
}

/// Where machine `id` is asked to update its server, and with what: an SSH machine through its own
/// open tunnel only.
fn update_target(id: &str) -> Option<(String, Credentials)> {
    let entry = saved_host(id).ok()??;
    if over_ssh(id, Some(&entry)).ok()? {
        let ready = crate::ssh::ready_at(id)?;
        Some((ready.url, Credentials::given_at(&entry, &ready.place)))
    } else {
        Some((entry_address(&entry)?, Credentials::of(&entry)))
    }
}

/// Whether machine `id` is reached over SSH. An entry that is marked so but has no SSH machine (its
/// list was deleted or restored in part) must not be taken for a server at that address.
fn over_ssh(id: &str, entry: Option<&Value>) -> Result<bool, String> {
    let listed = crate::ssh::is_saved(id)?;
    if !listed && entry.is_some_and(|entry| entry.get(SSH_PLACE).is_some()) {
        return Err("This SSH machine is missing from the list of SSH machines".into());
    }
    Ok(listed)
}

/// The machine `id` ready to be connected to: its tunnel open and its server asked, or why not.
/// The credential comes from the saved entry and is sent to that entry's own address only.
pub(crate) async fn switch_target(id: &str, wanted: &impl Fn() -> bool) -> Result<Target, SwitchOutcome> {
    if id == LOCAL_HOST_ID {
        let origin = crate::server_service::ready_origin()
            .ok_or_else(|| SwitchOutcome::refused("unreachable", "The local OpenChamber server is not ready"))?;
        let client = crate::sync::own_server(&origin).map_err(|error| SwitchOutcome::refused("unreachable", error))?;
        return Ok(Target { client, auth: false, ssh: false, files: String::new(), server_id: String::new(), still: Box::new(|| true) });
    }
    if enterprise::remote_machines_blocked() {
        return Err(SwitchOutcome::refused("policy", enterprise::REFUSAL));
    }
    let saved = saved_host(id).map_err(|error| SwitchOutcome::refused("missing", error))?;
    let ssh = over_ssh(id, saved.as_ref()).map_err(|error| SwitchOutcome::refused("missing", error))?;
    // A tunnel that opens may bring a new sign-in with it.
    let (saved, tunnel) = if ssh {
        let way = crate::ssh::open_tunnel(id, wanted).await.map_err(|error| SwitchOutcome::refused("ssh", error))?;
        (saved_host(id).map_err(|error| SwitchOutcome::refused("missing", error))?, Some(way))
    } else {
        (saved, None)
    };
    let Some(entry) = saved.clone().or_else(|| ssh.then(|| json!({}))) else {
        return Err(SwitchOutcome::refused("missing", "This server is no longer saved"));
    };
    let way = if let Some(way) = tunnel {
        way
    } else {
        let url = entry_address(&entry)
            .ok_or_else(|| SwitchOutcome::refused("relay", "This build cannot connect through the relay yet"))?;
        Way { url, place: None, open: std::sync::Arc::new(|| true) }
    };
    let address = way.url.as_str();
    // The place is the one this tunnel leads to: the saved one may have changed while it opened.
    let credentials_of = {
        let place = way.place.clone();
        move |entry: &Value| match &place {
            Some(place) => Credentials::given_at(entry, place),
            None => Credentials::of(entry),
        }
    };
    let credentials = credentials_of(&entry);
    // What was read above may have changed while the tunnel opened or the server was asked.
    let still = {
        let (id, credentials, open) = (id.to_owned(), credentials.clone(), way.open.clone());
        move || open() && !enterprise::remote_machines_blocked()
            && saved_host(&id).is_ok_and(|now| over_ssh(&id, now.as_ref()) == Ok(ssh) && now.is_some() == saved.is_some()
                && now.is_none_or(|now| credentials_of(&now) == credentials && (ssh || entry_address(&now) == entry_address(&entry))))
    };
    let Credentials { token, headers, server_id } = &credentials;
    let ask = async {
        if !still() {
            return ("changed", None);
        }
        // A server that does not answer here is not an old one without an id: nobody knows who it is.
        let reported = match reported_server_id(address, headers).await {
            Ok(reported) => reported,
            Err(status) => return (status, None),
        };
        if !still() {
            return ("changed", None);
        }
        (probe_as(address, token, headers, server_id, &reported, &still).await, reported)
    };
    let (status, reported) = with_deadline(ask, SWITCH_PROBE).await.unwrap_or(("unreachable", None));
    if matches!(status, "unreachable" | "wrong-service" | "incompatible") && still() {
        return Err(SwitchOutcome::refused(status, ""));
    }
    let files = if ssh { way.url.clone() } else { String::new() };
    let client = host_client(&way, token, headers, reported.as_deref().unwrap_or_default());
    Ok(Target { client, auth: status == "auth", ssh, files, server_id: reported.unwrap_or_default(), still: Box::new(still) })
}

/// What goes to a saved machine alone.
#[derive(Clone, Default, PartialEq)]
struct Credentials {
    token: String,
    headers: String,
    server_id: String,
}

impl Credentials {
    fn of(entry: &Value) -> Self {
        Self {
            token: text(entry.get("clientToken")).unwrap_or_default(),
            headers: entry.get("requestHeaders").map(Value::to_string).unwrap_or_default(),
            server_id: text(entry.get("serverId")).unwrap_or_default(),
        }
    }

    /// What an SSH machine that leads to `place` gets of `entry`: nothing that was given elsewhere.
    fn given_at(entry: &Value, place: &str) -> Self {
        if entry.get(SSH_PLACE).and_then(Value::as_str) == Some(place) { Self::of(entry) } else { Self::default() }
    }
}

fn saved_host(id: &str) -> Result<Option<Value>, String> {
    Ok(read_store()?.get("hosts").and_then(Value::as_array)
        .and_then(|hosts| hosts.iter().find(|host| host.get("id").and_then(Value::as_str) == Some(id))).cloned())
}

fn entry_address(entry: &Value) -> Option<String> {
    text(entry.get("apiUrl")).or_else(|| text(entry.get("url"))).and_then(|url| normalize_host_url(&url))
}

/// `url` without the name and password it may carry: an address is shown and written into messages.
fn without_login(url: &str) -> String {
    let Some((scheme, rest)) = url.split_once("://") else { return url.to_owned() };
    let end = rest.find(['/', '?', '#', '\\']).unwrap_or(rest.len());
    let host = rest[..end].rfind('@').map_or(rest, |at| &rest[at + 1..]);
    format!("{scheme}://{host}")
}

/// The key TSX keeps the data of machine `id` under. A server that took another's place at the same
/// address gets a key of its own. One without an id gets a new key at every connection: a draft it
/// was not sent waits under the key, and would go to whoever has that key next.
pub(crate) fn runtime_key(id: &str, server_id: &str) -> String {
    if id == LOCAL_HOST_ID {
        return LOCAL_HOST_ID.into();
    }
    match known_server(id, server_id) {
        Some(0) => format!("host:{id}"),
        Some(number) => format!("host:{id}~{number}"),
        None => {
            let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |now| now.as_nanos());
            format!("host:{id}~{now}")
        }
    }
}

/// Machine `host`'s server gives itself `id` in place of `before` now.
pub(crate) fn server_renamed(host: &str, before: &str, id: &str) {
    let Ok(mut store) = read_store() else { return };
    let entries = store.get_mut("hosts").and_then(Value::as_array_mut).into_iter().flatten();
    for entry in entries.filter(|entry| entry.get("id").and_then(Value::as_str) == Some(host) && entry.get("serverId").and_then(Value::as_str) == Some(before)) {
        entry["serverId"] = json!(id);
    }
    let seen = store.get_mut("servers").and_then(|servers| servers.get_mut(host)).and_then(Value::as_array_mut).into_iter().flatten();
    for seen in seen.filter(|seen| *seen == before) {
        *seen = json!(id);
    }
    let _ = write_store(&store);
}

/// Which of the servers seen as machine `id` this one is, kept in the file; `None` for one without
/// an id, or when that cannot be read or kept.
fn known_server(id: &str, server_id: &str) -> Option<usize> {
    if server_id.is_empty() {
        return None;
    }
    let mut store = read_store().ok()?;
    let known = store.entry("servers").or_insert_with(|| json!({}));
    if !known.is_object() {
        *known = json!({});
    }
    let mut seen = known.get(id).and_then(Value::as_array).cloned().unwrap_or_default();
    if let Some(number) = seen.iter().position(|seen| seen == server_id) {
        return Some(number);
    }
    seen.push(json!(server_id));
    let number = seen.len() - 1;
    known[id] = Value::Array(seen);
    write_store(&store).ok()?;
    Some(number)
}

/// The address that `token` and `request_headers` may be sent to for the machine at `url`, if any: what is
/// saved with an SSH machine goes through its own tunnel only, to the place it is for. ssh's own port is
/// never the answer, also without credentials or with ones whose machine is not in the list any more.
pub(crate) fn carrier(url: &str, token: &str, request_headers: &str) -> Option<String> {
    let carried = serde_json::from_str::<Value>(request_headers).ok()
        .filter(|headers| headers.as_object().is_some_and(|headers| !headers.is_empty()));
    let port = own_port(&normalize_host_url(url)?);
    if token.is_empty() && carried.is_none() {
        let Some(port) = port else { return Some(url.to_owned()) };
        // Reading the list also notes the ports in it.
        read_store().ok()?;
        let machines = crate::ssh::saved_ids().ok()?;
        if !crate::ssh::was_port(port) {
            return Some(url.to_owned());
        }
        return machines.iter().filter_map(|id| crate::ssh::ready_at(id))
            .find(|ready| own_port(&ready.at) == Some(port)).map(|ready| ready.url);
    }
    let store = read_store().ok()?;
    let hosts = store.get("hosts").and_then(Value::as_array).into_iter().flatten();
    let mut to = None;
    for host in hosts.filter(|host| (!token.is_empty() && text(host.get("clientToken")).as_deref() == Some(token))
        || (carried.is_some() && host.get("requestHeaders") == carried.as_ref())) {
        let id = host.get("id").and_then(Value::as_str).unwrap_or_default();
        if over_ssh(id, Some(host)).ok()? {
            let ready = crate::ssh::ready_at(id)?;
            if Credentials::given_at(host, &ready.place) != Credentials::of(host) || join(&ready.at, "") != join(url.trim(), "") {
                return None;
            }
            to = Some(ready.url);
        }
    }
    // Credentials of no SSH machine: whose they are is not known, so they do not go through a tunnel either.
    to.or_else(|| (!port.is_some_and(crate::ssh::was_port)).then(|| url.to_owned()))
}

/// Drops the entries of the SSH machines `removed`, and the credentials of those that now lead to
/// another place (`moved`): the token was given by the server that was there before. A machine with a
/// nickname in `named` goes by it at once, as Electron's `setSshInstances` has it.
pub(crate) fn follow_instances(removed: &[String], moved: &[String], named: &std::collections::HashMap<String, String>) -> Result<(), String> {
    let mut store = read_store()?;
    let Some(hosts) = store.get_mut("hosts").and_then(Value::as_array_mut) else { return Ok(()) };
    let before = hosts.clone();
    let one_of = |host: &Value, ids: &[String]| host.get("id").and_then(Value::as_str).is_some_and(|id| ids.iter().any(|gone| gone == id));
    hosts.retain(|host| !one_of(host, removed));
    for host in hosts.iter_mut().filter(|host| one_of(host, moved)) {
        if let Some(host) = host.as_object_mut() {
            for key in ["clientToken", "requestHeaders", "serverId"] {
                host.remove(key);
            }
        }
    }
    for host in hosts.iter_mut() {
        if let Some(name) = host.get("id").and_then(Value::as_str).and_then(|id| named.get(id)) {
            host["label"] = json!(name);
        }
    }
    if *hosts == before { Ok(()) } else { write_store(&store) }
}

/// Signs in to the saved machine `id`, which the windows reach through `client`, and keeps the client
/// token it gives. `server_id` is who answered when they connected: another one that took the
/// address since gets no password.
pub(crate) async fn sign_in(id: &str, client: &Server, server_id: &str, password: String, trust: bool, install_id: String) -> &'static str {
    let address = client.base.clone();
    sign_in_with(id, client, async |headers| {
        if !server_id.is_empty() {
            let reported = with_deadline(reported_server_id(&address, &headers), SWITCH_PROBE).await.ok_or("unreachable")??;
            if reported.as_deref() != Some(server_id) {
                return Err("wrong-service".into());
            }
        }
        let answer = DesktopHosts::password_login(address, password, trust, headers, install_id).await?;
        // The address may have changed hands after the question above. An older server gives no id here.
        let answered = serde_json::from_str::<Value>(&answer).ok().and_then(|answer| text(answer.get("serverId")));
        if !server_id.is_empty() && answered.is_some_and(|answered| answered != server_id) {
            return Err("wrong-service".into());
        }
        Ok(answer)
    }).await
}

pub(crate) async fn sign_in_with(id: &str, client: &Server, login: impl AsyncFnOnce(String) -> Result<String, String>) -> &'static str {
    let address = client.base.as_str();
    let saved = |store: &Map<String, Value>| store.get("hosts").and_then(Value::as_array)
        .and_then(|hosts| hosts.iter().find(|host| host.get("id").and_then(Value::as_str) == Some(id))).cloned();
    let Ok(before) = read_store().map(|store| saved(&store)) else { return "error" };
    let Ok(tunnel) = over_ssh(id, before.as_ref()) else { return "error" };
    let ready = if tunnel { crate::ssh::ready_at(id) } else { None };
    let led_to = ready.as_ref().map(|ready| ready.place.as_str());
    if id == LOCAL_HOST_ID || (before.is_none() && !tunnel) {
        return "error";
    }
    // The entry may name another server by now, and another machine's tunnel may have come up on
    // the same port: the address alone does not tell them apart, `client` does.
    let still_there = |entry: &Option<Value>| {
        let place = if tunnel {
            crate::ssh::ready_at(id).filter(|ready| led_to == Some(ready.place.as_str())).map(|ready| ready.url)
        } else {
            entry.as_ref().and_then(entry_address)
        };
        client.is_open() && place.is_some_and(|place| join(&place, "") == join(address, ""))
    };
    if !still_there(&before) {
        return "error";
    }
    let request_headers = before.as_ref().map(|entry| match led_to {
        Some(place) => Credentials::given_at(entry, place),
        None => Credentials::of(entry),
    }).unwrap_or_default().headers;
    let Ok(answer) = login(request_headers).await else {
        return "error";
    };
    let answer: Value = serde_json::from_str(&answer).unwrap_or(Value::Null);
    let Some(token) = text(answer.get("token")) else {
        return match answer.get("status").and_then(Value::as_u64) {
            Some(401) => "locked",
            Some(429) => "rate-limited",
            _ => "error",
        };
    };
    let Ok(mut store) = read_store() else { return "error" };
    if !still_there(&saved(&store)) {
        return "error";
    }
    keep_token(&mut store, id, ready.as_ref().map_or(address, |ready| ready.at.as_str()), Some(token), led_to);
    if write_store(&store).is_ok() { "ok" } else { "error" }
}

/// Puts `token`, if there is one, into machine `id`'s entry. An SSH machine gets its entry here, as the Electron
/// app's `updateHostRuntime` makes one.
/// `led_to` is where that machine leads now.
fn keep_token(store: &mut Map<String, Value>, id: &str, address: &str, token: Option<String>, led_to: Option<&str>) {
    let hosts = store.entry("hosts").or_insert_with(|| json!([]));
    let Some(hosts) = hosts.as_array_mut() else { return };
    let known = hosts.iter().position(|host| host.get("id").and_then(Value::as_str) == Some(id)).unwrap_or_else(|| {
        hosts.push(json!({ "id": id, "label": crate::ssh::label(id), "url": address, "apiUrl": address }));
        hosts.len() - 1
    });
    let Some(entry) = hosts[known].as_object_mut() else { return };
    if let Some(place) = led_to {
        // What an earlier place was given does not go to this one.
        if entry.get(SSH_PLACE).and_then(Value::as_str) != Some(place) {
            entry.remove("clientToken");
            entry.remove("requestHeaders");
            entry.remove("serverId");
        }
        entry.insert(SSH_PLACE.into(), json!(place));
    }
    if let Some(token) = token {
        entry.insert("clientToken".into(), Value::String(token));
    }
    mark_own_address(&mut hosts[known]);
}

/// Keeps the connected machine `id` as Electron's `updateSshHostRuntime` does: its name, its address and
/// the sign-in its server gave for the saved password, for the place its tunnel led to.
pub(crate) fn keep_connected(id: &str, place: &str, address: &str, given: Option<crate::ssh::Given>) -> Result<(), String> {
    let mut store = read_store()?;
    let (token, server_id) = given.map_or((None, None), |given| (Some(given.token), Some(given.server_id)));
    keep_token(&mut store, id, address, token, Some(place));
    let entry = store.get_mut("hosts").and_then(Value::as_array_mut)
        .and_then(|hosts| hosts.iter_mut().find(|host| host.get("id").and_then(Value::as_str) == Some(id)));
    if let Some(entry) = entry.and_then(Value::as_object_mut) {
        entry.insert("label".into(), json!(crate::ssh::label(id)));
        entry.insert("url".into(), json!(address));
        entry.insert("apiUrl".into(), json!(address));
        match server_id {
            Some(Some(server_id)) => { entry.insert("serverId".into(), Value::String(server_id)); }
            Some(None) => { entry.remove("serverId"); }
            None => {}
        }
    }
    write_store(&store)
}

/// Says that the credentials of `host`, just given by the user, are for its address on this Mac.
fn mark_own_address(host: &mut Value) {
    if host.get(SSH_PLACE).is_none() && Credentials::of(host) != Credentials::default()
        && entry_address(host).is_some_and(|address| is_this_mac(&address))
    {
        host[OWN_ADDRESS] = Value::Bool(true);
    }
}

fn authority(url: &str) -> &str {
    let rest = url.split_once("://").map_or(url, |(_, rest)| rest);
    &rest[..rest.find(['/', '?', '#', '\\']).unwrap_or(rest.len())]
}

/// The port of the normalized address `url` when that is this Mac.
fn own_port(url: &str) -> Option<u16> {
    if !is_this_mac(url) {
        return None;
    }
    let written = authority(url).rsplit_once(':').map(|(_, port)| port).filter(|port| !port.ends_with(']'));
    let secure = url.get(..6).is_some_and(|scheme| scheme.eq_ignore_ascii_case("https:"));
    written.and_then(|port| port.parse().ok()).or(Some(if secure { 443 } else { 80 }))
}

/// Whether the normalized address `url` is this Mac, where the ports of tunnels are.
fn is_this_mac(url: &str) -> bool {
    let authority = authority(url);
    let host = match authority.strip_prefix('[') {
        Some(v6) => v6.split(']').next().unwrap_or(v6),
        None => authority.split(':').next().unwrap_or(authority),
    };
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    match host.parse::<std::net::IpAddr>().map(|ip| ip.to_canonical()) {
        Ok(ip) => ip.is_loopback() || ip.is_unspecified(),
        Err(_) => host == "localhost" || host.ends_with(".localhost"),
    }
}

/// The connection to a saved machine with its own token and headers, and no others: `Server::new`
/// would fall back to a password from the environment. It sends nothing once `way` leads elsewhere,
/// or once another server than `server_id` answers there; empty for one that gives itself no id.
pub(crate) fn host_client(way: &Way, token: &str, request_headers: &str, server_id: &str) -> Server {
    let (address, open) = (way.url.as_str(), way.open.clone());
    let client = Server::anonymous(address.split(['?', '#']).next().unwrap_or(address))
        .with_request_headers(headers(request_headers, "").into_iter().filter(|(name, _)| name != "Accept").collect())
        .expecting(server_id)
        .while_open(move || open());
    if token.is_empty() { client } else { client.with_authorization(&format!("Bearer {token}")) }
}

async fn probe_status(url: &str, client_token: &str, request_headers: &str, expected_server_id: &str) -> &'static str {
    let carrier = || carrier(url, client_token.trim(), request_headers);
    let Some(to) = carrier() else { return "unreachable" };
    let reported = if expected_server_id.trim().is_empty() { Ok(None) } else { reported_server_id(&to, request_headers).await };
    // A tunnel may end between two requests.
    let still = || carrier().as_ref() == Some(&to);
    match reported {
        Err("wrong-service") => "wrong-service",
        _ if !still() => "unreachable",
        // Only shown in the list: the version request below says what is wrong.
        reported => probe_as(&to, client_token, request_headers, expected_server_id, &reported.unwrap_or_default(), &still).await,
    }
}

/// The id the server at `url` gives itself; `None` when it answers without one. Asked with the
/// machine's saved headers, which a proxy in front of it may need, and without its token. `Err` is
/// the status of a server that did not say: a redirect leads to something else.
async fn reported_server_id(url: &str, request_headers: &str) -> Result<Option<String>, &'static str> {
    let base = normalize_host_url(url).ok_or("unreachable")?;
    let mut request = HttpRequest::get(join(&base, "/health"));
    request.headers = headers(request_headers, "");
    request.follow_redirects = false;
    // Another server may be at this address since it was asked last.
    request.cache = HttpCache::NoStore;
    let response = fetch(request).await.map_err(|_| "unreachable")?;
    if (300..400).contains(&response.status()) || response.head.redirected {
        return Err("wrong-service");
    }
    if !response.ok() {
        return Err("unreachable");
    }
    Ok(serde_json::from_slice::<Value>(&response.body).ok().and_then(|payload| text(payload.get("serverId"))))
}

/// Asks the server at `url` with the credentials, before each request only while `still` holds.
async fn probe_as(
    url: &str,
    client_token: &str,
    request_headers: &str,
    expected_server_id: &str,
    reported: &Option<String>,
    still: &impl Fn() -> bool,
) -> &'static str {
    let Some(base) = normalize_host_url(url) else { return "unreachable" };
    let expected = expected_server_id.trim();
    if !expected.is_empty() && reported.as_ref().is_some_and(|id| id != expected) {
        return "wrong-service";
    }
    let get = |path: &str| {
        let mut request = HttpRequest::get(join(&base, path));
        request.headers = headers(request_headers, client_token);
        request.follow_redirects = false;
        request.cache = HttpCache::NoStore;
        fetch(request)
    };
    let Ok(version) = get("/api/version").await else { return "unreachable" };
    if matches!(version.status(), 401 | 403) {
        return "auth";
    }
    if !version.ok() {
        return "unreachable";
    }
    let verdict = classify_version(&serde_json::from_slice::<Value>(&version.body).unwrap_or(Value::Null));
    if verdict != "ok" {
        return verdict;
    }
    if !still() {
        return "unreachable";
    }
    let Ok(session) = get("/auth/session").await else { return "unreachable" };
    if matches!(session.status(), 401 | 403) {
        return "auth";
    }
    if session.ok() { "ok" } else { "unreachable" }
}

/// The Electron app's `classifyVersionPayload`.
fn classify_version(payload: &Value) -> &'static str {
    if payload.get("status").and_then(Value::as_str) != Some("ok") {
        return "wrong-service";
    }
    let Some(compatibility) = payload.get("compatibility").filter(|value| value.is_object() || value.is_array()) else {
        return "wrong-service";
    };
    let version = payload.get("openchamberVersion").and_then(Value::as_str).unwrap_or("").trim();
    let capable = compatibility
        .get("capabilities")
        .and_then(Value::as_array)
        .is_some_and(|capabilities| capabilities.iter().any(|value| value.as_str() == Some("api.runtime-url.v1")));
    let major = version.split('.').next().and_then(|major| major.parse::<u64>().ok());
    if !capable || version.contains('.') && major.is_some_and(|major| major < 2) {
        return "incompatible";
    }
    let api = compatibility.get("apiVersion").and_then(Value::as_f64);
    let min_client = compatibility.get("minClientApiVersion").and_then(Value::as_f64).unwrap_or(0.0);
    if api != Some(1.0) || min_client > 1.0 {
        return "update-recommended";
    }
    "ok"
}

/// Waits for `future` at most `limit`; `None` once the limit passed.
async fn with_deadline<F: Future>(future: F, limit: Duration) -> Option<F::Output> {
    let mut future = pin!(future);
    let mut deadline = pin!(timer(limit));
    std::future::poll_fn(|cx| {
        if let Poll::Ready(output) = future.as_mut().poll(cx) {
            return Poll::Ready(Some(output));
        }
        if deadline.as_mut().poll(cx).is_ready() {
            return Poll::Ready(None);
        }
        Poll::Pending
    })
    .await
}

/// The request headers a host was saved with (JSON object), without
/// `Authorization` and with no line breaks (the Electron app's
/// `sanitizeRuntimeRequestHeaders`), plus `Accept` and the bearer token.
fn headers(request_headers: &str, client_token: &str) -> Vec<(String, String)> {
    let mut list: Vec<(String, String)> = serde_json::from_str::<Map<String, Value>>(request_headers)
        .unwrap_or_default()
        .into_iter()
        .filter_map(|(name, value)| Some((name.trim().to_owned(), value.as_str()?.trim().to_owned())))
        .filter(|(name, value)| {
            !name.is_empty()
                && !value.is_empty()
                && !name.contains(['\r', '\n', ':'])
                && !value.contains(['\r', '\n'])
                && !name.eq_ignore_ascii_case("authorization")
        })
        .collect();
    list.push(("Accept".into(), "application/json".into()));
    let token = client_token.trim();
    if !token.is_empty() {
        list.push(("Authorization".into(), format!("Bearer {token}")));
    }
    list
}

/// The Electron app's `normalizeHostUrl`: an http or https URL without its
/// fragment, and without a login.
fn normalize_host_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let (scheme, rest) = trimmed.split_once("://")?;
    if !matches!(scheme.to_ascii_lowercase().as_str(), "http" | "https") || rest.is_empty() || rest.starts_with('/') {
        return None;
    }
    if rest.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return None;
    }
    let without_fragment = without_login(trimmed.split('#').next().unwrap_or(trimmed));
    let has_path = rest.contains('/');
    Some(if has_path { without_fragment } else { format!("{without_fragment}/") })
}

fn join(base: &str, path: &str) -> String {
    let base = base.split('?').next().unwrap_or(base).trim_end_matches('/');
    format!("{base}{path}")
}

fn text(value: Option<&Value>) -> Option<String> {
    value.and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty()).map(str::to_owned)
}

/// The Electron app's `buildStoredHostEntry`, keeping `nodeId` and `serverId`.
fn stored_host(entry: &Value) -> Option<Value> {
    let id = text(entry.get("id"))?;
    if id == LOCAL_HOST_ID {
        return None;
    }
    let mut stored = Map::new();
    let relay = entry.get("relay").and_then(stored_relay);
    let url = text(entry.get("url")).and_then(|url| normalize_host_url(&url));
    let api_url = text(entry.get("apiUrl")).and_then(|url| normalize_host_url(&url));
    let label = text(entry.get("label")).map(|label| without_login(&label));
    match (&url, &relay) {
        (Some(url), _) => {
            stored.insert("label".into(), Value::String(label.unwrap_or_else(|| url.clone())));
            stored.insert("url".into(), Value::String(url.clone()));
            stored.insert("apiUrl".into(), Value::String(api_url.clone().unwrap_or_else(|| url.clone())));
        }
        (None, Some(relay)) => {
            let server = relay.get("serverId").and_then(Value::as_str).unwrap_or_default().to_owned();
            stored.insert("label".into(), Value::String(label.unwrap_or_else(|| format!("relay://{server}"))));
            stored.insert("url".into(), Value::String(format!("relay://{server}")));
            if let Some(api_url) = &api_url {
                stored.insert("apiUrl".into(), Value::String(api_url.clone()));
            }
        }
        (None, None) => return None,
    }
    stored.insert("id".into(), Value::String(id));
    if let Some(token) = text(entry.get("clientToken")) {
        stored.insert("clientToken".into(), Value::String(token));
    }
    let request_headers: Map<String, Value> =
        headers(&entry.get("requestHeaders").map(Value::to_string).unwrap_or_default(), "")
            .into_iter()
            .filter(|(name, _)| name != "Accept")
            .map(|(name, value)| (name, Value::String(value)))
            .collect();
    if !request_headers.is_empty() {
        stored.insert("requestHeaders".into(), Value::Object(request_headers));
    }
    if let Some(relay) = relay {
        stored.insert("relay".into(), relay);
    }
    for key in ["instanceId", "nodeId", "serverId"] {
        if let Some(value) = text(entry.get(key)) {
            stored.insert(key.into(), Value::String(value));
        }
    }
    Some(Value::Object(stored))
}

/// The Electron app's `sanitizeHostRelayForStorage`.
fn stored_relay(value: &Value) -> Option<Value> {
    let relay_url = text(value.get("relayUrl"))?;
    let server_id = text(value.get("serverId"))?;
    let jwk = value.get("hostEncPubJwk")?.as_object()?;
    if !["kty", "crv", "x"].iter().all(|key| jwk.get(*key).is_some_and(Value::is_string)) {
        return None;
    }
    let scheme = relay_url.split_once("://")?.0.to_ascii_lowercase();
    if scheme != "ws" && scheme != "wss" {
        return None;
    }
    Some(json!({ "relayUrl": relay_url, "serverId": server_id, "hostEncPubJwk": Value::Object(jwk.clone()) }))
}

fn data_path(name: &str) -> Result<PathBuf, String> {
    let dir = nsh_core::data_dir().ok_or("The app has no data folder")?;
    std::fs::create_dir_all(&dir).map_err(|error| format!("The app's data folder: {error}"))?;
    Ok(dir.join(name))
}

thread_local! {
    /// The list of an app without a data folder (a headless run), for as long as it runs.
    static UNSAVED: std::cell::RefCell<Map<String, Value>> = std::cell::RefCell::default();
}

/// The saved machines. Entries of an earlier build may hold a login in their address; it leaves the
/// file here.
fn read_store() -> Result<Map<String, Value>, String> {
    let mut store = read_saved()?;
    let mut dropped = false;
    for host in store.get_mut("hosts").and_then(Value::as_array_mut).into_iter().flatten() {
        for key in ["label", "url", "apiUrl"] {
            let Some(held) = host.get(key).and_then(Value::as_str) else { continue };
            let clean = without_login(held);
            if clean != held {
                host[key] = Value::String(clean);
                dropped = true;
            }
        }
    }
    // An entry of an SSH machine without the mark is from an earlier build: nobody can say which place
    // its token is from. When its machine is not listed any more, it looks like a server at a port of
    // this Mac, where anything may listen now, so it loses what it was given and asks to sign in.
    let hosts = || store.get("hosts").and_then(Value::as_array).into_iter().flatten();
    if hosts().any(|host| host.get(SSH_PLACE).is_none()) && let Ok(machines) = crate::ssh::saved_ids() {
        for host in store.get_mut("hosts").and_then(Value::as_array_mut).into_iter().flatten() {
            let listed = host.get("id").and_then(Value::as_str).is_some_and(|id| machines.iter().any(|machine| machine == id));
            let doubtful = host.get(OWN_ADDRESS).is_none() && Credentials::of(host) != Credentials::default()
                && entry_address(host).is_some_and(|address| is_this_mac(&address));
            let Some(host) = host.as_object_mut().filter(|host| !host.contains_key(SSH_PLACE)) else { continue };
            if listed {
                host.insert(SSH_PLACE.into(), json!(""));
                dropped = true;
            } else if doubtful {
                for key in ["clientToken", "requestHeaders", "serverId"] {
                    host.remove(key);
                }
                dropped = true;
            }
        }
    }
    // Noted while the entry is there: it may be deleted while a request for it is under way.
    for host in store.get("hosts").and_then(Value::as_array).into_iter().flatten().filter(|host| host.get(SSH_PLACE).is_some()) {
        entry_address(host).and_then(|address| own_port(&address)).into_iter().for_each(crate::ssh::note_port);
    }
    if dropped && let Err(error) = write_store(&store) {
        eprintln!("openchamber: the saved machines were not rewritten: {error}");
    }
    Ok(store)
}

fn read_saved() -> Result<Map<String, Value>, String> {
    if nsh_core::data_dir().is_none() {
        return Ok(UNSAVED.with_borrow(Map::clone));
    }
    let path = data_path(STORE)?;
    match std::fs::read(&path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| format!("{} is not valid JSON", path.display())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Map::new()),
        Err(error) => Err(format!("The saved machines could not be read: {error}")),
    }
}

fn write_store(store: &Map<String, Value>) -> Result<(), String> {
    if nsh_core::data_dir().is_none() {
        UNSAVED.set(store.clone());
        return Ok(());
    }
    let path = data_path(STORE)?;
    let bytes = serde_json::to_vec_pretty(store).map_err(|error| error.to_string())?;
    write_private(&path, &bytes)
}

/// Writes `bytes` to `path` through a temporary file the user alone can
/// read, then renames it into place.
pub(crate) fn write_private(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    let temporary = path.with_extension("tmp");
    {
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&temporary).map_err(|error| format!("Saving failed: {error}"))?;
        std::io::Write::write_all(&mut file, bytes).map_err(|error| format!("Saving failed: {error}"))?;
        file.sync_all().map_err(|error| format!("Saving failed: {error}"))?;
    }
    std::fs::rename(&temporary, path).map_err(|error| format!("Saving failed: {error}"))
}

pub(crate) mod enterprise {
    //! The enterprise policy's `remoteMachines`, read as
    //! `packages/web/server/lib/enterprise-mode.ts` reads it: the policy file
    //! governs when it turns enterprise mode on; otherwise the environment.

    use serde_json::Value;

    pub(crate) const REFUSAL: &str = "Your organization's policy turns off other machines on this computer. An administrator can allow them with \"remoteMachines\": true in the policy file.";

    fn policy_paths() -> Vec<std::path::PathBuf> {
        // A test with a data folder has its policy there, not the one of the machine it runs on.
        #[cfg(test)]
        if let Some(folder) = nsh_core::data_dir() {
            return vec![folder.join("policy.json")];
        }
        if cfg!(target_os = "macos") {
            return vec!["/Library/Application Support/OpenChamber/policy.json".into()];
        }
        if cfg!(target_os = "windows") {
            let fixed = std::path::PathBuf::from(r"C:\ProgramData\OpenChamber\policy.json");
            let from_env = std::env::var("ProgramData")
                .ok()
                .map(|data| data.trim().to_owned())
                .filter(|data| !data.is_empty())
                .map(|data| std::path::PathBuf::from(data).join("OpenChamber").join("policy.json"));
            return match from_env {
                Some(path) if path.to_string_lossy().to_lowercase() != fixed.to_string_lossy().to_lowercase() => {
                    vec![fixed, path]
                }
                _ => vec![fixed],
            };
        }
        vec!["/etc/openchamber/policy.json".into()]
    }

    enum File {
        Missing,
        Invalid,
        Ok(Value),
    }

    fn read_policy() -> File {
        for path in policy_paths() {
            match std::fs::read_to_string(&path) {
                Ok(text) => {
                    return match serde_json::from_str::<Value>(text.trim_start_matches('\u{feff}')) {
                        Ok(value) if value.is_object() && valid_flags(&value) => File::Ok(value),
                        _ => File::Invalid,
                    };
                }
                Err(error)
                    if matches!(error.kind(), std::io::ErrorKind::NotFound | std::io::ErrorKind::NotADirectory) => {}
                Err(_) => return File::Invalid,
            }
        }
        File::Missing
    }

    /// The whole file checked as `policyFileSchema` checks it
    /// (`enterprise-mode.ts`): one malformed key makes the file invalid,
    /// which fails closed, as the server reads it.
    pub(crate) fn valid_flags(value: &Value) -> bool {
        const BOOLEANS: &[&str] = &[
            "enterpriseMode",
            "allowNetworkAccess",
            "allowWebhooks",
            "remoteMachines",
            "remoteMachineFiles",
            "allowLocalExtensions",
            "hideBuiltinSkillCatalogs",
            "desktopBackgroundServer",
            "accountSync",
            "accountSyncSecrets",
        ];
        const MODES: &[&str] = &["ask", "safety", "auto"];
        let text = |v: &Value| v.is_string();
        let optional = |key: &str, check: &dyn Fn(&Value) -> bool| value.get(key).is_none_or(check);
        let in_modes = |v: &Value| v.as_str().is_some_and(|mode| MODES.contains(&mode));
        let jev_ok = |v: &Value| {
            let Some(jev) = v.as_object() else { return false };
            let field = |key: &str| jev.get(key).is_none_or(Value::is_string);
            let filled = |key: &str| jev.get(key).and_then(Value::as_str).is_some_and(|s| !s.trim().is_empty());
            ["url", "model", "apiKey", "format"].iter().all(|key| field(key))
                && (filled("url") || !(filled("model") || filled("apiKey") || filled("format")))
        };
        let workflows_ok = |v: &Value| {
            let Some(workflows) = v.as_object() else { return false };
            workflows.get("enabled").is_none_or(Value::is_boolean)
                && workflows.get("webhooksReadOnly").is_none_or(Value::is_boolean)
                && workflows
                    .get("autoApprove")
                    .is_none_or(|a| a.as_str().is_some_and(|a| ["never", "leads", "always"].contains(&a)))
        };
        let modes = value.get("permissionModes").and_then(Value::as_array);
        let default_mode = value.get("permissionDefaultMode").and_then(Value::as_str);
        BOOLEANS.iter().all(|key| optional(key, &Value::is_boolean))
            && ["organization", "relayUrl", "opencodeBinary"].iter().all(|key| optional(key, &text))
            && optional("allowedExtensions", &|v| {
                v.as_array().is_some_and(|list| {
                    list.len() <= 200 && list.iter().all(|e| e.as_str().is_some_and(|e| !e.trim().is_empty()))
                })
            })
            && optional("jev", &jev_ok)
            && optional("permissionModes", &|v| {
                v.as_array().is_some_and(|list| !list.is_empty() && list.iter().all(in_modes))
            })
            && optional("permissionDefaultMode", &in_modes)
            && optional("workflows", &workflows_ok)
            && match (default_mode, modes) {
                (Some(mode), Some(list)) if mode != "ask" => list.iter().any(|m| m.as_str() == Some(mode)),
                _ => true,
            }
    }

    fn env_flag(name: &str) -> bool {
        std::env::var(name).map(|value| matches!(value.trim().to_lowercase().as_str(), "1" | "true")).unwrap_or(false)
    }

    /// Whether a listener of the app's may face the network: not in
    /// enterprise mode unless the policy allows network access.
    pub(crate) fn network_access_blocked() -> bool {
        let file = match read_policy() {
            File::Invalid => return true,
            File::Ok(value) => Some(value),
            File::Missing => None,
        };
        let governs =
            file.as_ref().and_then(|value| value.get("enterpriseMode")).and_then(Value::as_bool) == Some(true);
        let enterprise = governs || env_flag("OPENCHAMBER_ENTERPRISE_MODE");
        let allowed = match file.as_ref().and_then(|value| value.get("allowNetworkAccess")).and_then(Value::as_bool) {
            Some(allowed) => allowed,
            None if governs => false,
            None => env_flag("OPENCHAMBER_ALLOW_NETWORK_ACCESS"),
        };
        enterprise && !allowed
    }

    /// Whether the policy keeps the desktop server from running on after the
    /// app quits: `desktopBackgroundServer: false`, or an unreadable file.
    pub(crate) fn background_server_blocked() -> bool {
        match read_policy() {
            File::Invalid => true,
            File::Ok(value) => value.get("desktopBackgroundServer").and_then(Value::as_bool) == Some(false),
            File::Missing => false,
        }
    }

    pub(crate) fn remote_machines_blocked() -> bool {
        let file = match read_policy() {
            File::Invalid => return true,
            File::Ok(value) => Some(value),
            File::Missing => None,
        };
        let governs =
            file.as_ref().and_then(|value| value.get("enterpriseMode")).and_then(Value::as_bool) == Some(true);
        let enterprise = governs || env_flag("OPENCHAMBER_ENTERPRISE_MODE");
        let allowed = match file.as_ref().and_then(|value| value.get("remoteMachines")).and_then(Value::as_bool) {
            Some(allowed) => allowed,
            None if governs => false,
            None => !enterprise || env_flag("OPENCHAMBER_ALLOW_REMOTE_MACHINES"),
        };
        !allowed
    }
}

#[cfg(test)]
thread_local! {
    /// What the servers of a test answer, by path, and what they were asked.
    static ANSWERS: std::cell::Cell<fn(&str) -> (u16, &'static str)> = const { std::cell::Cell::new(|_| (404, "")) };
    static ASKED: std::cell::RefCell<Vec<String>> = std::cell::RefCell::default();
    /// The requests go to whoever listens at their address instead.
    static SENT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// In place of the engine's network, which a test of this crate does not have.
#[cfg(test)]
async fn fetch(request: HttpRequest) -> Result<HttpResponse, String> {
    assert_eq!(request.cache, HttpCache::NoStore, "{}", request.url);
    ASKED.with_borrow_mut(|asked| asked.push(format!("{} {:?}", request.url, request.headers)));
    let path = request.url.splitn(4, '/').nth(3).unwrap_or_default();
    let (status, body) = if SENT.get() {
        let failed = |error: std::io::Error| error.to_string();
        let mut stream = std::net::TcpStream::connect(authority(&request.url)).map_err(failed)?;
        stream.set_read_timeout(Some(Duration::from_secs(2))).map_err(failed)?;
        let headers: String = request.headers.iter().map(|(name, value)| format!("{name}: {value}\r\n")).collect();
        std::io::Write::write_all(&mut stream, format!("GET /{path} HTTP/1.1\r\n{headers}\r\n").as_bytes()).map_err(failed)?;
        let mut answer = String::new();
        std::io::Read::read_to_string(&mut stream, &mut answer).map_err(failed)?;
        (200, answer.split_once("\r\n\r\n").ok_or("no answer")?.1.to_owned())
    } else {
        let (status, body) = ANSWERS.get()(path);
        (status, body.to_owned())
    };
    let head = nsh_core::element::HttpHead { status, status_text: String::new(), url: request.url.clone(), redirected: false, headers: Vec::new() };
    Ok(HttpResponse { head, body: body.into() })
}

/// Replaces the list of machines in a test.
#[cfg(test)]
pub(crate) fn set_hosts(hosts: Value) {
    let mut store = read_store().unwrap();
    store.insert("hosts".into(), hosts);
    write_store(&store).unwrap();
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    #[test]
    fn a_malformed_policy_file_is_invalid_as_a_whole() {
        use super::enterprise::valid_flags;
        assert!(valid_flags(&json!({ "enterpriseMode": true, "remoteMachines": true })));
        assert!(!valid_flags(&json!({ "enterpriseMode": true, "remoteMachines": true, "permissionModes": "ask" })));
        assert!(!valid_flags(&json!({ "jev": { "model": "m" } })));
        assert!(!valid_flags(&json!({ "permissionModes": ["ask"], "permissionDefaultMode": "auto" })));
        assert!(valid_flags(&json!({ "permissionModes": ["safety"], "permissionDefaultMode": "safety" })));
    }

    #[test]
    fn an_ssh_machine_that_leads_elsewhere_keeps_its_entry_without_credentials() {
        use super::{follow_instances, read_store, write_store};
        let given = |id: &str| json!({ "id": id, "label": id, "clientToken": id, "requestHeaders": { "X-Door": id }, "serverId": id });
        write_store(json!({ "hosts": [given("gone"), given("moved"), given("kept")] }).as_object().unwrap()).unwrap();
        follow_instances(&["gone".into()], &["moved".into()], &Default::default()).unwrap();
        assert_eq!(read_store().unwrap()["hosts"], json!([{ "id": "moved", "label": "moved" }, given("kept")]));
    }

    #[test]
    fn saving_one_machine_leaves_the_others_as_they_are_now() {
        use super::{DesktopHosts, read_store, set_hosts};
        let host = |id: &str, token: &str| json!({ "id": id, "label": id, "url": format!("http://{id}.test/"), "apiUrl": format!("http://{id}.test/"), "clientToken": token });
        set_hosts(json!([host("a", "old"), host("removed", "r")]));
        // Meanwhile `a` signed in again and `removed` went.
        set_hosts(json!([host("a", "new"), host("removed", "r")]));
        DesktopHosts::remove_host("removed".into()).unwrap();
        DesktopHosts::save_host(host("paired", "p").to_string()).unwrap();
        DesktopHosts::set_default(Some("a".into())).unwrap();
        DesktopHosts::save_host(host("paired", "p2").to_string()).unwrap();
        let store = read_store().unwrap();
        assert_eq!(store["hosts"], json!([host("paired", "p2"), host("a", "new")]));
        assert_eq!(store["defaultHostId"], json!("a"));
    }

    #[test]
    fn a_server_gets_only_the_drafts_that_were_written_on_it() {
        use super::{UNSAVED, runtime_key};
        assert_eq!(runtime_key("local", "one"), "local");
        assert_eq!(runtime_key("a", "one"), "host:a");
        assert_eq!(runtime_key("a", "two"), "host:a~1");
        assert_eq!(runtime_key("a", "one"), "host:a");

        // A is seen without an id first, then B answers at its address and has one.
        let nameless = [runtime_key("b", ""), runtime_key("b", "")];
        let named = runtime_key("b", "B");
        assert_eq!(named, "host:b");
        let later = runtime_key("b", "");
        assert!(nameless[0] != nameless[1] && !nameless.contains(&named) && !nameless.contains(&later) && later != named);
        UNSAVED.with_borrow_mut(|store| store.clear());
    }

    #[test]
    fn an_entry_whose_ssh_machine_is_not_listed_is_no_server_of_its_own() {
        use super::{Credentials, DesktopHosts, carrier, over_ssh, read_store, saved_host, set_hosts, update_target};
        use crate::ssh::DesktopSsh;
        let url = "http://127.0.0.1:4100/";
        let machine = json!({ "instances": [{ "id": "box", "sshCommand": "ssh box", "remoteOpenchamber": { "mode": "external", "preferredPort": 3000 } }] });
        DesktopSsh::set_instances(machine.to_string()).unwrap();
        // Saved by an earlier build: which place gave this token is not known.
        set_hosts(json!([{ "id": "box", "label": "Box", "url": url, "clientToken": "box", "requestHeaders": { "X-Door": "box" } }, { "id": "plain", "url": "http://p.test/", "clientToken": "p" }]));
        let entry = || saved_host("box").unwrap().unwrap();
        assert_eq!(over_ssh("box", Some(&entry())), Ok(true));
        assert_eq!(Credentials::given_at(&entry(), &crate::ssh::place_text("box").unwrap()).token, "");

        let mut store = read_store().unwrap();
        super::keep_token(&mut store, "box", url, Some("new".into()), crate::ssh::place_text("box").as_deref());
        super::write_store(&store).unwrap();
        assert_eq!(Credentials::given_at(&entry(), &crate::ssh::place_text("box").unwrap()).token, "new");
        assert_eq!(entry().get("requestHeaders"), None);
        assert!(!DesktopHosts::get().unwrap().contains("sshPlace"));

        // The list changed without the app: another place, then no list at all.
        crate::ssh::set_list(json!({ "instances": [{ "id": "box", "sshCommand": "ssh elsewhere", "remoteOpenchamber": { "preferredPort": 3000 } }] }));
        assert_eq!(Credentials::given_at(&entry(), &crate::ssh::place_text("box").unwrap()).token, "");
        crate::ssh::set_list(json!({}));
        assert!(over_ssh("box", Some(&entry())).is_err() && update_target("box").is_none());
        assert_eq!((carrier(url, "new", "{}"), carrier("http://p.test/", "p", "{}")), (None, Some("http://p.test/".into())));
        // Renaming it does not make it a server of its own either.
        DesktopHosts::save_host(json!({ "id": "box", "label": "New name", "url": url, "clientToken": "new" }).to_string()).unwrap();
        assert!(over_ssh("box", Some(&entry())).is_err());
        assert_eq!(update_target("plain").map(|(base, credentials)| (base, credentials.token)), Some(("http://p.test/".into(), "p".into())));
        set_hosts(json!([]));
    }

    #[cfg(unix)]
    #[test]
    fn a_server_behind_ssh_is_asked_to_update_through_its_open_tunnel_only() {
        use super::{keep_token, read_store, update_target, write_store};
        use crate::ssh::{end_tunnel, hold_tunnel, place_text};
        hold_tunnel("update", "ssh box", "http://127.0.0.1:4100");
        let mut store = read_store().unwrap();
        keep_token(&mut store, "update", "http://127.0.0.1:4100", Some("box".into()), place_text("update").as_deref());
        store["hosts"][0]["requestHeaders"] = json!({ "X-Door": "box" });
        write_store(&store).unwrap();
        let asked = || update_target("update").map(|(base, credentials)| (base, credentials.token, credentials.headers));
        let (to, token, headers) = asked().unwrap();
        assert_eq!((token.as_str(), headers.as_str()), ("box", r#"{"X-Door":"box"}"#));
        assert!(to.starts_with("http://127.0.0.1:") && to != "http://127.0.0.1:4100");
        end_tunnel("update");
        assert_eq!(asked(), None);
    }

    const VERSION: &str = r#"{"status":"ok","openchamberVersion":"2.9.0","compatibility":{"capabilities":["api.runtime-url.v1"],"apiVersion":1,"minClientApiVersion":1}}"#;

    fn target_of(id: &str, wanted: impl Fn() -> bool) -> Result<super::Target, super::SwitchOutcome> {
        super::ASKED.take();
        tokio::runtime::Builder::new_current_thread().enable_time().build().unwrap().block_on(super::switch_target(id, &wanted))
    }

    #[cfg(unix)]
    #[test]
    fn a_tunnel_gets_the_token_of_the_place_it_leads_to_and_only_while_it_is_open() {
        use super::{ANSWERS, ASKED, read_store, write_store};
        use crate::ssh::{end_tunnel, hold_tunnel, place_text, set_list, set_phase};
        let url = "http://127.0.0.1:4100";
        let list = |command: &str| json!({ "instances": [{ "id": "way", "sshCommand": command, "remoteOpenchamber": { "mode": "external", "preferredPort": 3000 } }] });
        ANSWERS.set(|path| (200, if path == "health" { r#"{"serverId":"s"}"# } else { VERSION }));
        hold_tunnel("way", "ssh a", url);
        let give = |token: &str| {
            let mut store = read_store().unwrap();
            keep_token(&mut store, "way", url, Some(token.into()), place_text("way").as_deref());
            write_store(&store).unwrap();
        };

        give("of-a");
        let target = target_of("way", || true).ok().unwrap();
        assert!(ASKED.with_borrow(|asked| asked.iter().any(|line| line.contains("api/version") && line.contains("of-a"))));
        assert!(target.files.starts_with("http://127.0.0.1:") && target.files != url && target.client.base == target.files);
        assert!(!ASKED.with_borrow(|asked| asked.iter().any(|line| line.contains(url))), "nothing is sent to ssh's own port");
        assert!(target.ssh && !target.auth && target.server_id == "s" && (target.still)() && target.client.is_open());
        end_tunnel("way");
        assert!(!(target.still)() && !target.client.is_open());

        // The token is of b. The list says a when the tunnel starts, and b again before it is up.
        hold_tunnel("way", "ssh a", url);
        set_list(list("ssh b"));
        give("of-b");
        set_list(list("ssh a"));
        set_phase("way", "forwarding");
        let target = target_of("way", || {
            set_list(list("ssh b"));
            set_phase("way", "ready");
            true
        });
        assert!(target.is_ok());
        let asked = ASKED.take();
        assert!(!asked.is_empty() && !asked.iter().any(|line| line.contains("of-b")), "{asked:?}");
        end_tunnel("way");
    }

    #[cfg(unix)]
    #[test]
    fn the_list_sends_nothing_to_a_port_whose_tunnel_ended_between_two_requests() {
        use super::{ANSWERS, ASKED, read_store, write_store};
        use crate::ssh::{end_tunnel, hold_tunnel, place_text};
        let url = "http://127.0.0.1:4100";
        let probe = || {
            hold_tunnel("list", "ssh a", url);
            let mut store = read_store().unwrap();
            keep_token(&mut store, "list", url, Some("of-list".into()), place_text("list").as_deref());
            write_store(&store).unwrap();
            ASKED.take();
            let status = tokio::runtime::Builder::new_current_thread().enable_time().build().unwrap()
                .block_on(super::probe_status(url, "of-list", "{}", "s"));
            let asked = ASKED.take();
            assert!(!asked.iter().any(|line| line.contains(url)), "{asked:?}");
            (status, asked.iter().map(|line| line.contains("of-list")).collect::<Vec<_>>())
        };
        const HEALTH: (u16, &str) = (200, r#"{"serverId":"s"}"#);
        ANSWERS.set(|path| if path == "health" { HEALTH } else { (200, VERSION) });
        assert_eq!(probe(), ("ok", vec![false, true, true]));
        ANSWERS.set(|path| {
            if path == "health" { end_tunnel("list"); HEALTH } else { (200, VERSION) }
        });
        assert_eq!(probe(), ("unreachable", vec![false]));
        ANSWERS.set(|path| {
            if path == "health" { HEALTH } else { end_tunnel("list"); (200, VERSION) }
        });
        assert_eq!(probe(), ("unreachable", vec![false, true]));
    }

    /// What the list says of the server at `url`, asked over the network.
    #[cfg(unix)]
    fn probed(url: &str, token: &str) -> &'static str {
        super::SENT.set(true);
        let status = tokio::runtime::Builder::new_current_thread().enable_time().build().unwrap()
            .block_on(super::probe_status(url, token, "{}", ""));
        super::SENT.set(false);
        status
    }

    #[cfg(unix)]
    #[test]
    fn a_program_on_the_port_of_an_ssh_machine_without_a_token_is_not_probed() {
        use super::set_hosts;
        use crate::ssh::{TestSsh, end_tunnel, set_list, told};
        let ssh = TestSsh::start("bare", "ssh box", 0);
        let url = format!("http://127.0.0.1:{}", ssh.port);
        let entry = json!([{ "id": "bare", "label": "Box", "url": url, "apiUrl": url }]);
        set_hosts(entry.clone());
        // It answers `clip`, which is no OpenChamber.
        assert_eq!(probed(&url, ""), "wrong-service", "an open tunnel is asked");
        end_tunnel("bare");
        let stranger = std::net::TcpListener::bind(("127.0.0.1", ssh.port)).unwrap();
        for address in [url.clone(), format!("http://localhost:{}/", ssh.port), format!(" HTTP://me@127.0.0.1:{}/#x", ssh.port)] {
            assert_eq!(probed(&address, ""), "unreachable", "{address}");
        }
        assert_eq!(told(&stranger), (0, Vec::new()));

        // Its ssh did not run since the app started: only the list tells whose port this is.
        let stranger = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", stranger.local_addr().unwrap());
        set_hosts(json!([{ "id": "bare", "label": "Box", "url": url, "apiUrl": url }]));
        assert_eq!(probed(&url, ""), "unreachable");
        assert_eq!(told(&stranger), (0, Vec::new()));
        set_hosts(json!([]));
        set_list(json!({}));
    }

    #[cfg(unix)]
    #[test]
    fn the_second_probe_of_a_machine_deleted_after_the_first_sends_no_token() {
        use super::{read_store, set_hosts, write_store};
        use crate::ssh::{DesktopSsh, TestSsh, end_tunnel, place_text, told};
        for ran in [true, false] {
            let ssh = TestSsh::start("deleted", "ssh box", 0);
            end_tunnel("deleted");
            // Without a run the port is one that no ssh of this app had.
            let stranger = std::net::TcpListener::bind(("127.0.0.1", if ran { ssh.port } else { 0 })).unwrap();
            let url = format!("http://{}", stranger.local_addr().unwrap());
            let mut store = read_store().unwrap();
            keep_token(&mut store, "deleted", &url, Some("secret".into()), place_text("deleted").as_deref());
            write_store(&store).unwrap();
            assert_eq!(probed(&url, "secret"), "unreachable");
            DesktopSsh::set_instances(json!({ "instances": [] }).to_string()).unwrap();
            assert_eq!(read_store().unwrap()["hosts"], json!([]));
            assert_eq!(probed(&url, "secret"), "unreachable");
            let (connections, bytes) = told(&stranger);
            assert_eq!((connections, String::from_utf8_lossy(&bytes).as_ref()), (0, ""), "ran: {ran}");
        }
        set_hosts(json!([]));
    }

    #[cfg(unix)]
    #[test]
    fn a_server_the_user_runs_at_a_port_of_this_mac_is_probed() {
        use super::set_hosts;
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || (0..4).map(|_| {
            let (mut stream, _) = listener.accept().unwrap();
            let mut asked = [0; 1024];
            let length = stream.read(&mut asked).unwrap();
            stream.write_all(format!("HTTP/1.1 200 OK\r\n\r\n{VERSION}").as_bytes()).unwrap();
            String::from_utf8_lossy(&asked[..length]).into_owned()
        }).collect::<Vec<_>>());
        // Typed and not saved yet, then saved with a token.
        assert_eq!(probed(&url, ""), "ok");
        set_hosts(json!([{ "id": "typed", "url": url, "clientToken": "typed", "ownAddress": true }]));
        assert_eq!(probed(&url, "typed"), "ok");
        let asked = server.join().unwrap();
        assert!(asked[0].starts_with("GET /api/version ") && !asked[1].contains("Bearer"), "{asked:?}");
        assert!(asked[2..].iter().all(|request| request.contains("Authorization: Bearer typed")), "{asked:?}");
        set_hosts(json!([]));
    }

    #[test]
    fn a_token_an_earlier_build_kept_for_a_port_of_this_mac_is_not_sent_without_its_ssh_machine() {
        use super::{ANSWERS, ASKED, DesktopHosts, carrier, read_saved, read_store, saved_host, update_target, write_store};
        let given = |id: &str, url: &str| json!({ "id": id, "label": id, "url": url, "apiUrl": url, "clientToken": "old", "requestHeaders": { "X-Door": "old" }, "serverId": "s" });
        for (list, url) in [
            (json!({}), "http://127.0.0.1:4300/"),
            (json!({ "instances": [{ "id": "another", "sshCommand": "ssh box" }] }), "http://localhost:4300/"),
            (json!({}), "http://[::1]:4300/"),
        ] {
            crate::ssh::set_list(list);
            write_store(json!({ "hosts": [given("lost", url), given("far", "http://far.test/")] }).as_object().unwrap()).unwrap();
            assert_eq!(update_target("lost").unwrap().1.token, "");
            assert!(!format!("{:?}", read_saved().unwrap()["hosts"][0]).contains("old"));
            assert_eq!(saved_host("far").unwrap().unwrap(), given("far", "http://far.test/"));

            ANSWERS.set(|path| if path == "health" { (200, "{}") } else { (401, "") });
            assert!(target_of("lost", || true).is_ok_and(|target| target.auth), "it asks to sign in");
            assert!(!ASKED.take().iter().any(|line| line.contains("old")));

            // Signed in again, now for the address itself.
            let mut store = read_store().unwrap();
            keep_token(&mut store, "lost", url, Some("new".into()), None);
            write_store(&store).unwrap();
            assert_eq!(update_target("lost").unwrap().1.token, "new");
            assert!(carrier(url, "new", "{}").as_deref() == Some(url) && !DesktopHosts::get().unwrap().contains("ownAddress"));
        }
        DesktopHosts::save_host(given("typed", "http://127.0.0.1:4200/").to_string()).unwrap();
        assert_eq!(saved_host("typed").unwrap().unwrap()["clientToken"], "old");
        crate::ssh::set_list(json!({}));
    }

    #[test]
    fn a_server_that_answers_something_else_about_itself_is_nobody_known() {
        use super::{ANSWERS, ASKED, set_hosts};
        set_hosts(json!([{ "id": "odd", "url": "http://odd.test/", "clientToken": "odd" }]));
        ANSWERS.set(|_| (302, VERSION));
        assert!(target_of("odd", || true).is_err_and(|refused| refused.status == "wrong-service"));
        let asked = ASKED.take();
        assert!(asked.len() == 1 && !asked[0].contains("Bearer"), "{asked:?}");
        ANSWERS.set(|path| (200, if path == "health" { "<html>ok</html>" } else { VERSION }));
        assert!(target_of("odd", || true).is_ok_and(|target| target.server_id.is_empty()));
        ANSWERS.set(|_| (200, "<html>ok</html>"));
        assert!(target_of("odd", || true).is_err_and(|refused| refused.status == "wrong-service"));
        set_hosts(json!([]));
    }

    #[test]
    fn a_server_that_took_the_address_is_not_told_to_update() {
        use super::{ANSWERS, ASKED, DesktopHosts, set_hosts};
        set_hosts(json!([{ "id": "old", "url": "http://old.test/", "clientToken": "old", "serverId": "a" }]));
        let update = || {
            ASKED.take();
            let answer = tokio::runtime::Builder::new_current_thread().enable_time().build().unwrap().block_on(DesktopHosts::update_server("old".into())).unwrap();
            (answer.contains("started"), ASKED.take().iter().any(|line| line.contains("Bearer old")))
        };
        ANSWERS.set(|path| (200, if path == "health" { r#"{"serverId":"b"}"# } else { r#"{"success":true}"# }));
        assert_eq!(update(), (false, false));
        ANSWERS.set(|path| (200, if path == "health" { r#"{"serverId":"a"}"# } else { r#"{"success":true}"# }));
        assert_eq!(update(), (true, true));
        set_hosts(json!([]));
    }

    #[test]
    fn a_server_that_the_user_gave_a_new_id_stays_the_same_machine() {
        use super::{runtime_key, saved_host, server_renamed, set_hosts};
        set_hosts(json!([{ "id": "renamed", "url": "http://renamed.test/", "serverId": "a" }]));
        let key = runtime_key("renamed", "a");
        server_renamed("renamed", "a", "b");
        assert_eq!(saved_host("renamed").unwrap().unwrap()["serverId"], "b");
        assert_eq!(runtime_key("renamed", "b"), key);
        assert_ne!(runtime_key("renamed", "a"), key);
        set_hosts(json!([]));
    }

    #[test]
    fn a_connection_expects_the_server_that_answered_when_it_was_made() {
        use super::{ANSWERS, set_hosts};
        use crate::server_identity_tests::{Stub, other};
        let stub = Stub::new(other);
        set_hosts(json!([{ "id": "kept", "url": stub.url(), "clientToken": "old", "ownAddress": true }]));
        ANSWERS.set(|path| (200, if path == "health" { r#"{"serverId":"mine"}"# } else { VERSION }));
        assert!(target_of("kept", || true).unwrap().client.get("/api/a").unwrap_err().is_another_server());
        ANSWERS.set(|path| (200, if path == "health" { r#"{"status":"ok"}"# } else { VERSION }));
        target_of("kept", || true).unwrap().client.get("/api/a").unwrap();
        assert_eq!(stub.seen(), ["get /health", "get /api/a|authorization: bearer old"]);
        set_hosts(json!([]));
    }

    #[test]
    fn a_server_that_took_the_address_since_the_window_connected_gets_no_password() {
        use super::{ANSWERS, ASKED, saved_host, set_hosts, sign_in};
        set_hosts(json!([{ "id": "moved", "url": "http://moved.test/", "clientToken": "old" }]));
        ANSWERS.set(|path| (200, if path == "health" { r#"{"serverId":"b"}"# } else { r#"{"clientToken":"new"}"# }));
        let signed_in_to = |server_id: &str| {
            ASKED.take();
            let client = opencode_kit::client::Server::anonymous("http://moved.test");
            let answer = tokio::runtime::Builder::new_current_thread().enable_time().build().unwrap()
                .block_on(sign_in("moved", &client, server_id, "secret".into(), false, "install".into()));
            (answer, ASKED.take().iter().any(|line| line.contains("/auth/session")), saved_host("moved").unwrap().unwrap()["clientToken"].clone())
        };
        assert_eq!(signed_in_to("a"), ("error", false, json!("old")));
        assert_eq!(signed_in_to("b"), ("ok", true, json!("new")));
        ANSWERS.set(|path| (200, if path == "health" { r#"{"serverId":"b"}"# } else { r#"{"clientToken":"of c","serverId":"c"}"# }));
        assert_eq!(signed_in_to("b"), ("error", true, json!("new")));
        set_hosts(json!([]));
    }

    #[test]
    fn a_login_in_an_address_is_neither_shown_nor_kept_nor_used() {
        use super::{DesktopHosts, entry_address, read_saved, write_store};
        write_store(json!({ "hosts": [{ "id": "old", "label": "https://me:pass@box.test/", "url": "https://me:pass@box.test/", "apiUrl": "https://me:pass@box.test/" }] }).as_object().unwrap()).unwrap();
        assert!(!DesktopHosts::get().unwrap().contains("pass"));
        assert!(!format!("{:?}", read_saved().unwrap()).contains("pass"));
        DesktopHosts::save_host(json!({ "id": "new", "url": "https://me:pass@new.test" }).to_string()).unwrap();
        let saved = read_saved().unwrap();
        assert_eq!(saved["hosts"][0], json!({ "id": "new", "label": "https://new.test/", "url": "https://new.test/", "apiUrl": "https://new.test/" }));
        for (saved, shown) in [
            ("https://me:pass@box.test/app", "https://box.test/app"),
            ("https://me@box.test", "https://box.test/"),
            ("http://box.test/a@b?c=@d", "http://box.test/a@b?c=@d"),
            ("http://box.test#a@evil.test", "http://box.test/"),
        ] {
            assert_eq!(entry_address(&json!({ "url": saved })).as_deref(), Some(shown));
        }
    }

    use std::sync::Arc;

    use super::{Way, classify_version, headers, host_client, keep_token, normalize_host_url, stored_host};

    #[test]
    fn a_new_token_goes_to_its_own_entry_only() {
        let mut store = json!({ "hosts": [{ "id": "a", "clientToken": "one" }, { "id": "b", "clientToken": "two" }] });
        let store = store.as_object_mut().unwrap();
        keep_token(store, "b", "http://b", Some("three".into()), None);
        assert_eq!(store["hosts"], json!([{ "id": "a", "clientToken": "one" }, { "id": "b", "clientToken": "three" }]));
    }

    #[test]
    fn a_saved_machine_gets_its_own_credentials_and_nobody_elses() {
        use std::io::{BufRead, BufReader, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}/", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            (0..2).map(|_| {
                let (mut stream, _) = listener.accept().unwrap();
                let mut reader = BufReader::new(&mut stream);
                let mut seen = String::new();
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if line == "\r\n" { break; }
                    seen.push_str(&line.to_lowercase());
                }
                stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}").unwrap();
                seen
            }).collect::<Vec<_>>()
        });
        let way = Way { url: address.clone(), place: None, open: Arc::new(|| true) };
        let saved = r#"{"X-Access-Id":"door","Authorization":"Bearer stolen"}"#;
        assert!(host_client(&Way { url: address.clone(), place: None, open: Arc::new(|| false) }, "oc_client_one", saved, "").get("/api/info").is_err());
        host_client(&way, "oc_client_one", saved, "").get("/api/info").unwrap();
        host_client(&way, "", "", "").get("/api/info").unwrap();
        let seen = server.join().unwrap();
        assert!(seen[0].contains("authorization: bearer oc_client_one") && seen[0].contains("x-access-id: door"));
        assert!(!seen[0].contains("stolen"));
        assert!(!seen[1].contains("authorization") && !seen[1].contains("x-access-id"));
        let shown = format!("{:?}", host_client(&way, "oc_client_one", saved, ""));
        assert!(!shown.contains("oc_client_one") && !shown.contains("door"));
    }

    #[test]
    fn keeps_only_http_urls_without_their_fragment() {
        assert_eq!(normalize_host_url(" https://box.lan:3000/#x ").as_deref(), Some("https://box.lan:3000/"));
        assert_eq!(normalize_host_url("http://box.lan").as_deref(), Some("http://box.lan/"));
        assert_eq!(normalize_host_url("ftp://box.lan"), None);
        assert_eq!(normalize_host_url("javascript:alert(1)"), None);
    }

    #[test]
    fn stores_a_host_as_electron_does_and_drops_the_local_one() {
        let stored = stored_host(&json!({ "id": "box", "url": "https://box.lan", "clientToken": " t ", "requestHeaders": { "X-A": "1", "Authorization": "no", "Bad:Name": "x" } })).unwrap();
        assert_eq!(
            stored,
            json!({ "id": "box", "label": "https://box.lan/", "url": "https://box.lan/", "apiUrl": "https://box.lan/", "clientToken": "t", "requestHeaders": { "X-A": "1" } })
        );
        assert!(stored_host(&json!({ "id": "local", "url": "https://box.lan" })).is_none());
        assert!(stored_host(&json!({ "id": "x", "url": "file:///etc" })).is_none());
    }

    #[test]
    fn sends_no_authorization_from_saved_headers() {
        let list = headers(r#"{"authorization":"x","X-B":"2"}"#, "tok");
        assert!(list.contains(&("X-B".into(), "2".into())));
        assert_eq!(list.iter().filter(|(name, _)| name.eq_ignore_ascii_case("authorization")).count(), 1);
        assert!(list.contains(&("Authorization".into(), "Bearer tok".into())));
    }

    #[test]
    fn classifies_the_version_payload_as_electron_does() {
        let ok = json!({ "status": "ok", "openchamberVersion": "2.9.0", "compatibility": { "capabilities": ["api.runtime-url.v1"], "apiVersion": 1, "minClientApiVersion": 1 } });
        assert_eq!(classify_version(&ok), "ok");
        assert_eq!(classify_version(&json!({ "status": "nope" })), "wrong-service");
        let old = json!({ "status": "ok", "openchamberVersion": "1.4.0", "compatibility": { "capabilities": ["api.runtime-url.v1"], "apiVersion": 1 } });
        assert_eq!(classify_version(&old), "incompatible");
        let newer = json!({ "status": "ok", "openchamberVersion": "3.0.0", "compatibility": { "capabilities": ["api.runtime-url.v1"], "apiVersion": 2 } });
        assert_eq!(classify_version(&newer), "update-recommended");
    }
}
