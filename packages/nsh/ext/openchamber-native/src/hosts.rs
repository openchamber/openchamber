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

use nsh_core::{platform::HttpRequest, prelude::*};
use serde_json::{Map, Value, json};

const LOCAL_HOST_ID: &str = "local";
const STORE: &str = "desktop-hosts.json";
const INSTALL_ID: &str = "desktop-install-id";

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
        Ok(json!({
            "hosts": store.get("hosts").cloned().unwrap_or(json!([])),
            "defaultHostId": default,
            "initialHostChoiceCompleted": store.get("initialHostChoiceCompleted").cloned().unwrap_or(Value::Bool(false)),
            "remoteMachinesBlocked": blocked,
        })
        .to_string())
    }

    /// Saves `desktop_hosts_set`'s input (JSON): each host sanitized as the
    /// Electron app's `buildStoredHostEntry`, the default host (this
    /// machine while the policy blocks others), the first-choice flag and,
    /// when given, the local client token.
    pub fn set(input: String) -> Result<(), String> {
        let input: Value = serde_json::from_str(&input).map_err(|_| "Invalid hosts configuration".to_owned())?;
        let mut store = read_store()?;
        if let Some(hosts) = input.get("hosts").and_then(Value::as_array) {
            store.insert("hosts".into(), Value::Array(hosts.iter().filter_map(stored_host).collect()));
        }
        let default = text(input.get("defaultHostId"));
        let default = if enterprise::remote_machines_blocked() { Some(LOCAL_HOST_ID.to_owned()) } else { default };
        store.insert("defaultHostId".into(), default.map(Value::String).unwrap_or(Value::Null));
        if let Some(done) = input.get("initialHostChoiceCompleted").and_then(Value::as_bool) {
            store.insert("initialHostChoiceCompleted".into(), Value::Bool(done));
        }
        if let Some(token) = input.get("localClientToken") {
            match text(Some(token)) {
                Some(token) => store.insert("localClientToken".into(), Value::String(token)),
                None => store.remove("localClientToken"),
            };
        }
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
    /// `{ ok: true, token }` or `{ ok: false, status }`.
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
        let response = with_deadline(fetch(request), Duration::from_secs(10))
            .await
            .ok_or("Sign-in timed out")?
            .map_err(|_| "Sign-in failed")?;
        if !response.ok() {
            return Ok(json!({ "ok": false, "status": response.status() }).to_string());
        }
        let token =
            serde_json::from_slice::<Value>(&response.body).ok().and_then(|payload| text(payload.get("clientToken")));
        Ok(match token {
            Some(token) => json!({ "ok": true, "token": token }),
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
        let store = read_store()?;
        let host = store
            .get("hosts")
            .and_then(Value::as_array)
            .and_then(|hosts| {
                hosts.iter().find(|host| host.get("id").and_then(Value::as_str) == Some(host_id.as_str()))
            })
            .cloned();
        let Some(host) = host else { return Ok(json!({ "status": "failed", "error": null }).to_string()) };
        let Some(base) =
            text(host.get("apiUrl")).or_else(|| text(host.get("url"))).and_then(|url| normalize_host_url(&url))
        else {
            return Ok(json!({ "status": "failed", "error": null }).to_string());
        };
        let mut request = HttpRequest::post(join(&base, "/api/openchamber/update-install"), b"{}".to_vec());
        request.headers = headers(
            &host.get("requestHeaders").map(Value::to_string).unwrap_or_default(),
            &text(host.get("clientToken")).unwrap_or_default(),
        );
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

async fn probe_status(url: &str, client_token: &str, request_headers: &str, expected_server_id: &str) -> &'static str {
    let Some(base) = normalize_host_url(url) else { return "unreachable" };
    let expected = expected_server_id.trim();
    if !expected.is_empty() {
        let mut request = HttpRequest::get(join(&base, "/health"));
        request.headers = vec![("Accept".into(), "application/json".into())];
        request.follow_redirects = false;
        if let Ok(response) = fetch(request).await {
            let status = response.status();
            if (300..400).contains(&status) || response.head.redirected {
                return "wrong-service";
            }
            if response.ok() {
                let reported = serde_json::from_slice::<Value>(&response.body)
                    .ok()
                    .and_then(|payload| text(payload.get("serverId")));
                if reported.is_some_and(|reported| reported != expected) {
                    return "wrong-service";
                }
            }
        }
    }
    let get = |path: &str| {
        let mut request = HttpRequest::get(join(&base, path));
        request.headers = headers(request_headers, client_token);
        request.follow_redirects = false;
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
/// fragment.
fn normalize_host_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let (scheme, rest) = trimmed.split_once("://")?;
    if !matches!(scheme.to_ascii_lowercase().as_str(), "http" | "https") || rest.is_empty() || rest.starts_with('/') {
        return None;
    }
    if rest.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return None;
    }
    let without_fragment = trimmed.split('#').next().unwrap_or(trimmed);
    let has_path = rest.contains('/');
    Some(if has_path { without_fragment.to_owned() } else { format!("{without_fragment}/") })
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
    let label = text(entry.get("label"));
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

fn read_store() -> Result<Map<String, Value>, String> {
    let path = data_path(STORE)?;
    match std::fs::read(&path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| format!("{} is not valid JSON", path.display())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Map::new()),
        Err(error) => Err(format!("The saved machines could not be read: {error}")),
    }
}

fn write_store(store: &Map<String, Value>) -> Result<(), String> {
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

    use super::{classify_version, headers, normalize_host_url, stored_host};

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
