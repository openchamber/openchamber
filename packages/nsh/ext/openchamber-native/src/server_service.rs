//! The app's own OpenChamber server, run and kept as the Electron app keeps
//! it (`packages/electron/server-service`): the same `service.mjs` as a
//! long-lived process of its own under the Node runtime packaged beside the
//! app, reached over the same control channel (`protocol.mjs`: the profile's
//! endpoint, `run/server.key`, HMAC proofs both ways, JSON lines), attached
//! or started as `client.mjs` does, handed the window's token, and brought
//! back when it goes away as `desktop.mjs` does. DESKTOP.md says how the
//! server is packaged. The control channel uses Unix sockets and a Windows named pipe.

use std::{
    collections::{HashMap, VecDeque},
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        Arc, Mutex, OnceLock,
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc,
    },
    time::{Duration, Instant},
};

use nsh_core::prelude::*;
use serde_json::{Map, Value, json};

use crate::hosts::enterprise;

#[cfg(target_os = "macos")]
mod login;
mod shell_env;

const PROTOCOL_VERSION: u64 = 1;
const MAX_LINE_BYTES: u64 = 4 * 1024 * 1024;
const UNIX_SOCKET_PATH_LIMIT: usize = 100;
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(5);
const CONNECT_POLL: Duration = Duration::from_millis(100);
const SHUTDOWN_REQUEST_TIMEOUT: Duration = Duration::from_secs(5);
const STOP_DEADLINE: Duration = Duration::from_secs(25);
const START_TIMEOUT: Duration = Duration::from_secs(if cfg!(windows) { 120 } else { 60 });
const MAX_REPLACEMENTS: u32 = 2;
const SERVER_LOG_MAX_BYTES: u64 = 5 * 1024 * 1024;
/// The release app's id: its server reads the settings the Electron app and
/// `openchamber` read. Any other build (the test build) keeps its own in its
/// data folder, so it never rewrites the user's port or other settings.
const SHARED_SETTINGS_APP_ID: &str = "dev.openchamber.nsh";
/// Where a build with its own settings first starts its server, apart from the
/// Electron app's 57123; the service saves the port it got after that.
const OWN_SETTINGS_FIRST_PORT: u16 = 57124;
const RESTART_DELAYS_MS: [u64; 4] = [1_000, 2_000, 4_000, 8_000];
const RESTART_WINDOW: Duration = Duration::from_secs(5 * 60);
const RESTARTS_PER_WINDOW: usize = 5;
const RECOVERY_WAIT: Duration = Duration::from_secs(60);
const KEEP_RUNNING_SETTING: &str = "desktopKeepServerRunning";
const SERVER_FOLDER: &str = "openchamber-server";

#[derive(Clone, Debug)]
struct Launch {
    user_data: PathBuf,
    settings_path: PathBuf,
    server_dir: PathBuf,
    app_version: String,
    build_id: String,
    packaged: bool,
    /// Where a build with its own settings keeps OpenCode's data, config,
    /// state and cache (the service's `XDG_*`), unless the app asked for the
    /// user's real OpenCode data. `None` for the release app, whose server
    /// uses the user's OpenCode data as Electron's does.
    opencode_home: Option<PathBuf>,
    /// The server lives only as long as the app (Electron's in-process
    /// server: development, the AppImage, `OPENCHAMBER_DESKTOP_SERVICE=0`).
    attached: bool,
}

impl Launch {
    fn entry(&self) -> PathBuf {
        self.server_dir.join("service.mjs")
    }

    fn runtime(&self) -> PathBuf {
        self.server_dir.join(if cfg!(windows) { "node.exe" } else { "node" })
    }

    fn logs_dir(&self) -> PathBuf {
        self.user_data.join("logs")
    }
}

#[derive(Clone, Debug, PartialEq)]
struct ServerConfig {
    bind_host: &'static str,
    ui_password: Option<String>,
    lan_active: bool,
}

#[cfg(unix)]
type Stream = std::os::unix::net::UnixStream;
#[cfg(windows)]
mod windows;
#[cfg(windows)]
use windows::{NamedPipe as Stream, ServiceProcess};
#[cfg(not(any(unix, windows)))]
type Stream = std::fs::File;

struct Session {
    writer: Mutex<Stream>,
    pending: Mutex<HashMap<u64, mpsc::Sender<Result<Value, String>>>>,
    next_id: AtomicU64,
    info: Mutex<Value>,
    closed: AtomicBool,
    #[cfg(windows)]
    process: ServiceProcess,
}

impl Session {
    fn info(&self) -> Value {
        self.info.lock().map(|info| info.clone()).unwrap_or(Value::Null)
    }

    fn state(&self) -> String {
        self.info().get("state").and_then(Value::as_str).unwrap_or_default().to_owned()
    }

    fn request(&self, method: &str, params: Value, timeout: Duration) -> Result<Value, String> {
        if self.closed.load(Ordering::SeqCst) {
            return Err("the OpenChamber server is not connected".into());
        }
        let id = self.next_id.fetch_add(1, Ordering::SeqCst);
        let (send, receive) = mpsc::channel();
        self.pending.lock().map_err(|_| "control: lock poisoned")?.insert(id, send);
        let line = json!({ "t": "req", "id": id, "method": method, "params": params });
        if write_line(&self.writer, &line).is_err() {
            self.pending.lock().map_err(|_| "control: lock poisoned")?.remove(&id);
            return Err("control channel is closed".into());
        }
        match receive.recv_timeout(timeout) {
            Ok(result) => result,
            Err(_) => {
                if let Ok(mut pending) = self.pending.lock() {
                    pending.remove(&id);
                }
                Err(format!("control request {method} timed out"))
            }
        }
    }

    fn close(&self) {
        #[cfg(any(unix, windows))]
        if let Ok(stream) = self.writer.lock() {
            let _ = stream.shutdown(std::net::Shutdown::Both);
        }
        self.closed.store(true, Ordering::SeqCst);
    }
}

#[derive(Default)]
struct Service {
    launch: Option<Launch>,
    session: Option<Arc<Session>>,
    port: Option<u64>,
    token: String,
    started_here: bool,
    ending: Option<&'static str>,
    recovering: bool,
    restarts: VecDeque<Instant>,
    phase: &'static str,
    error: Option<String>,
    port_changed: bool,
    stop_on_quit: bool,
    notifications: VecDeque<Value>,
    /// Requests the server sent the app (`updater.*`), for TSX to carry out.
    requests: VecDeque<Value>,
    /// Their sessions, by the token TSX answers with.
    asked: HashMap<u64, (std::sync::Weak<Session>, Value)>,
    next_request: u64,
    /// Sessions the server notified about through its helper while no app
    /// was attached (macOS), to remove once the user opens them.
    helper_sessions: std::collections::HashSet<String>,
}

fn service() -> &'static Mutex<Service> {
    static SERVICE: OnceLock<Mutex<Service>> = OnceLock::new();
    SERVICE.get_or_init(|| Mutex::new(Service { phase: "stopped", ..Default::default() }))
}

fn changed() -> &'static tokio::sync::Notify {
    static CHANGED: OnceLock<tokio::sync::Notify> = OnceLock::new();
    CHANGED.get_or_init(tokio::sync::Notify::new)
}

static REVISION: AtomicU64 = AtomicU64::new(0);

fn notify_change() {
    REVISION.fetch_add(1, Ordering::AcqRel);
    changed().notify_waiters();
}

static LIFECYCLE: Mutex<()> = Mutex::new(());

fn update(apply: impl FnOnce(&mut Service)) {
    if let Ok(mut service) = service().lock() {
        apply(&mut service);
    }
    notify_change();
}

fn current() -> Option<Arc<Session>> {
    service()
        .lock()
        .ok()
        .and_then(|service| service.session.clone())
        .filter(|session| !session.closed.load(Ordering::SeqCst))
}

/// The address of the app's own server while it is ready.
pub(crate) fn ready_origin() -> Option<String> {
    let service = service().lock().ok()?;
    service.port.filter(|_| service.phase == "ready").map(|port| format!("http://127.0.0.1:{port}"))
}

#[cfg(feature = "desktop-sidecar-bearer")]
pub(crate) fn local_client_token(origin: &str) -> Option<String> {
    let service = service().lock().ok()?;
    local_connection_ready(&service, origin).then(|| service.token.clone())
}

#[cfg(feature = "desktop-sidecar-bearer")]
pub(crate) fn local_ready(origin: &str) -> bool {
    service().lock().is_ok_and(|service| local_connection_ready(&service, origin))
}

#[cfg(feature = "desktop-sidecar-bearer")]
fn local_connection_ready(service: &Service, origin: &str) -> bool {
    service.phase == "ready"
        && service.ending.is_none()
        && service.port.is_some_and(|port| origin.trim_end_matches('/') == format!("http://127.0.0.1:{port}"))
        && service.session.as_ref().is_some_and(|session| !session.closed.load(Ordering::Acquire))
}

async fn off_thread<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    let (send, receive) = tokio::sync::oneshot::channel();
    std::thread::spawn(move || {
        let _ = send.send(work());
    });
    receive.await.map_err(|_| "The server's worker stopped".to_owned())
}

/// The app's own OpenChamber server.
#[module]
pub struct DesktopServer;

#[module]
impl DesktopServer {
    /// Whether this build carries the server and can run it: the server
    /// folder beside the app (or `OPENCHAMBER_NSH_SERVER_DIR`), on macOS or
    /// Linux.
    pub fn supported() -> bool {
        cfg!(all(feature = "desktop-sidecar-bearer", any(target_os = "macos", target_os = "linux", windows)))
            && server_dir().is_some()
    }

    /// Attaches to the profile's server or starts it, hands it the window's
    /// token and resolves with `{ port, warm }` (JSON).
    /// `packaged` picks the settings folder as the Electron app does.
    pub async fn start(packaged: bool, app_version: String, real_opencode_data: bool) -> Result<String, String> {
        let launch = launch_for(packaged, &app_version, real_opencode_data)?;
        update(|service| {
            service.launch = Some(launch.clone());
            service.ending = None;
            service.phase = "starting";
            service.error = None;
            if service.token.is_empty() {
                service.token = new_client_token();
            }
        });
        let result = off_thread(move || connect(&launch)).await?;
        match result {
            Ok((port, warm)) => {
                update(|service| {
                    service.port = Some(port);
                    service.phase = "ready";
                });
                Ok(json!({ "port": port, "warm": warm }).to_string())
            }
            Err(error) => {
                update(|service| {
                    service.phase = "failed";
                    service.error = Some(error.clone());
                });
                Err(error)
            }
        }
    }

    /// `{ phase, port, error, portChanged }` (JSON): `starting`, `ready`,
    /// `recovering` while a lost server is brought back, `failed`, `stopped`.
    /// `portChanged` means the server came back on another port and the app
    /// should restart, as the Electron app does.
    pub fn state() -> String {
        let Ok(service) = service().lock() else { return "{}".into() };
        json!({ "phase": service.phase, "port": service.port, "error": service.error, "portChanged": service.port_changed,
            "revision": REVISION.load(Ordering::Acquire).to_string() })
            .to_string()
    }

    /// Resolves at the next change of `state`.
    pub async fn next_change(revision: String) -> bool {
        let mut notified = std::pin::pin!(changed().notified());
        notified.as_mut().enable();
        if revision.parse::<u64>().ok() == Some(REVISION.load(Ordering::Acquire)) {
            notified.await;
        }
        true
    }

    /// The target the server kept for a notification it showed while no
    /// window was attached (`openchamber://notification/<id>`): JSON
    /// `{ itemUrl, directory }` or `null`.
    pub async fn take_notification_click(id: String) -> Result<String, String> {
        if id.is_empty() || id.len() > 64 {
            return Ok("null".into());
        }
        let Some(session) = current() else { return Ok("null".into()) };
        off_thread(move || {
            session
                .request("takeNotificationClick", json!({ "id": id }), Duration::from_secs(10))
                .unwrap_or(Value::Null)
                .to_string()
        })
        .await
    }

    /// The server's requests to the app waiting for TSX (JSON list of
    /// `{ token, method }`).
    pub fn take_requests() -> String {
        service()
            .lock()
            .map(|mut service| json!(service.requests.drain(..).collect::<Vec<_>>()).to_string())
            .unwrap_or_else(|_| "[]".into())
    }

    /// Answers request `token`: `value` (JSON) when `ok`, else `value` is
    /// the error message. A request whose session is gone is dropped.
    pub fn answer_request(token: String, ok: bool, value: String) {
        let Ok(token) = token.parse::<u64>() else { return };
        let Some((session, id)) = service().lock().ok().and_then(|mut service| service.asked.remove(&token)) else {
            return;
        };
        let Some(session) = session.upgrade().filter(|session| !session.closed.load(Ordering::SeqCst)) else { return };
        let message = if ok {
            json!({ "t": "res", "id": id, "ok": true, "value": serde_json::from_str::<Value>(&value).unwrap_or(Value::Null) })
        } else {
            json!({ "t": "res", "id": id, "ok": false, "error": value })
        };
        let _ = write_line(&session.writer, &message);
    }

    /// Removes the helper's notifications of session `session_id`, if the
    /// server showed any while no app was attached (macOS).
    pub fn remove_helper_notifications(session_id: String) {
        let known = service().lock().map(|mut service| service.helper_sessions.remove(&session_id)).unwrap_or(false);
        let launch = service().lock().ok().and_then(|service| service.launch.clone());
        if !known || !cfg!(target_os = "macos") {
            return;
        }
        let Some(notifier) = launch.map(|launch| notifier_path(&launch)).filter(|path| path.is_file()) else { return };
        std::thread::spawn(move || {
            let child = Command::new(notifier)
                .arg("--remove")
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn();
            if let Ok(mut child) = child {
                if let Some(mut stdin) = child.stdin.take() {
                    let _ = writeln!(stdin, "{session_id}");
                }
                let _ = child.wait();
            }
        });
    }

    /// The notifications the server sent since the last call (JSON array),
    /// emptying the queue.
    pub fn take_notifications() -> String {
        service()
            .lock()
            .map(|mut service| serde_json::json!(service.notifications.drain(..).collect::<Vec<_>>()).to_string())
            .unwrap_or_else(|_| "[]".into())
    }

    /// Settings' background-server card (JSON, Electron's
    /// `desktop_server_service_status`).
    pub async fn service_status() -> Result<String, String> {
        let status = match current() {
            Some(session) => {
                off_thread(move || session.request("getServiceStatus", Value::Null, Duration::from_secs(30)).ok())
                    .await?
            }
            None => None,
        };
        let blocked = blocked_reason();
        Ok(json!({
            "supported": blocked != Some("unsupported"),
            "keepRunning": keeps_running(),
            "blockedReason": blocked,
            "running": status.as_ref().is_some_and(|status| !status.is_null()),
            "startedAt": status.as_ref().and_then(|status| status.get("startedAt")).cloned().unwrap_or(Value::Null),
        })
        .to_string())
    }

    /// Saves whether the server keeps running after the app quits; resolves
    /// with the setting as it now applies.
    pub fn set_keep_running(enabled: bool) -> Result<bool, String> {
        let launch = service().lock().ok().and_then(|service| service.launch.clone());
        let path = launch.map(|launch| launch.settings_path).unwrap_or_else(|| settings_path(true));
        mutate_settings(&path, |root| {
            root.insert(KEEP_RUNNING_SETTING.into(), json!(enabled));
        })?;
        Ok(keeps_running())
    }

    /// Whether the macOS login agent that starts the server is registered;
    /// `false` elsewhere.
    pub async fn login_agent_enabled() -> Result<bool, String> {
        #[cfg(target_os = "macos")]
        return off_thread(login::enabled).await;
        #[cfg(not(target_os = "macos"))]
        Ok(false)
    }

    /// Whether the login agent can be turned on: macOS, a bundled agent, and
    /// Keep working on.
    pub fn login_agent_can_run() -> bool {
        #[cfg(target_os = "macos")]
        return login::available() && keeps_running();
        #[cfg(not(target_os = "macos"))]
        false
    }

    /// Registers or removes the login agent; resolves with whether it is now
    /// registered.
    pub async fn set_login_agent(enabled: bool) -> Result<bool, String> {
        #[cfg(target_os = "macos")]
        {
            if !login::available() || (enabled && !keeps_running()) {
                return Ok(false);
            }
            let launch = service().lock().ok().and_then(|service| service.launch.clone());
            off_thread(move || {
                if enabled {
                    let launch = launch.ok_or("The local server has not started")?;
                    login::save_launch(
                        &launch.user_data,
                        &launch.settings_path,
                        &registry_id(&launch),
                        &opencode_cwd(),
                    )?;
                }
                login::set_enabled(enabled)?;
                Ok(enabled && login::enabled())
            })
            .await?
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = enabled;
            Ok(false)
        }
    }

    /// Asks the server to stop and resolves once it is back (or not).
    pub async fn restart() -> Result<bool, String> {
        off_thread(|| {
            let previous = current();
            if let Some(session) = &previous {
                session.request("shutdown", Value::Null, SHUTDOWN_REQUEST_TIMEOUT)?;
            }
            let started = Instant::now();
            while started.elapsed() < RECOVERY_WAIT {
                std::thread::sleep(Duration::from_millis(50));
                let recovering = service().lock().map(|service| service.recovering).unwrap_or(false);
                let next = current();
                if !recovering
                    && next
                        .as_ref()
                        .is_some_and(|next| previous.as_ref().is_none_or(|previous| !Arc::ptr_eq(next, previous)))
                {
                    return Ok(true);
                }
                if !recovering && started.elapsed() > Duration::from_secs(2) && next.is_none() {
                    return Ok(false);
                }
            }
            Ok(false)
        })
        .await?
    }

    /// The next quit stops the server even when it would keep running.
    pub fn stop_on_quit() {
        update(|service| service.stop_on_quit = true);
    }

    pub fn keeps_running_after_quit() -> bool {
        keeps_running()
    }

    pub fn background_launch_requested() -> bool {
        cfg!(any(windows, target_os = "linux"))
            && std::env::args_os().skip(1).any(|argument| argument == "--background")
    }

    /// Reads the local managed sidecar's quit risk over the authenticated control link.
    pub async fn quit_risk_status() -> Result<String, String> {
        let session = current().ok_or("desktop server is not connected")?;
        off_thread(move || {
            session
                .request("getQuitRiskStatus", Value::Null, Duration::from_secs(2))
                .map(|status| status.to_string())
        })
        .await?
    }

    /// What the app does with the server as it quits: leaves it running
    /// when the background setting, the policy and `stop_on_quit` allow,
    /// stops it otherwise. Resolves with `"detached"` or `"stopped"`.
    pub async fn end(update_pending: bool) -> Result<String, String> {
        let stop =
            service().lock().map(|service| service.stop_on_quit).unwrap_or(false) || update_pending || !keeps_running();
        let mode = if stop { "stop" } else { "detach" };
        update(|service| service.ending = Some(mode));
        off_thread(move || {
            let _lifecycle = LIFECYCLE.lock().map_err(|_| "server lifecycle: lock poisoned")?;
            let session = service().lock().ok().and_then(|mut service| service.session.take());
            if let Some(session) = session {
                if stop {
                    stop_session(&session)?;
                } else {
                    session.close();
                }
            }
            Ok::<(), String>(())
        })
        .await??;
        update(|service| service.phase = "stopped");
        Ok(if stop { "stopped".into() } else { "detached".into() })
    }

    /// Whether the window may reuse the managed OpenCode the server runs,
    /// for `api_base_url` on this server only (Electron's
    /// `canReuseManagedOpenCodePreflight`).
    pub async fn managed_opencode_compatible(api_base_url: String) -> Result<bool, String> {
        let Some(port) = service().lock().ok().and_then(|service| service.port) else { return Ok(false) };
        if api_base_url.trim() != format!("http://127.0.0.1:{port}/")
            && api_base_url.trim() != format!("http://127.0.0.1:{port}")
        {
            return Ok(false);
        }
        let Some(session) = current() else { return Ok(false) };
        off_thread(move || {
            session
                .request("getManagedOpenCodePreflight", Value::Null, Duration::from_secs(30))
                .ok()
                .and_then(|value| value.as_bool())
                .unwrap_or(false)
        })
        .await
    }

    /// Whether the server is idle for an update (`idle`, `busy`, `unknown`):
    /// no session working or waiting on the user.
    pub async fn update_idle() -> Result<String, String> {
        let Some(session) = current() else { return Ok("unknown".into()) };
        off_thread(move || {
            session
                .request("getUpdateIdleStatus", Value::Null, Duration::from_secs(15))
                .ok()
                .and_then(|value| value.get("state").and_then(Value::as_str).map(str::to_owned))
                .filter(|state| matches!(state.as_str(), "idle" | "busy" | "unknown"))
                .unwrap_or_else(|| "unknown".into())
        })
        .await
    }

    /// Tells the server whether a window has focus, so it notifies natively
    /// only when none has.
    pub async fn set_host_state(focused: bool) -> Result<(), String> {
        let Some(session) = current() else { return Ok(()) };
        let port = service().lock().ok().and_then(|service| service.port);
        let api = port.map(|port| format!("http://127.0.0.1:{port}")).unwrap_or_default();
        off_thread(move || {
            let _ = session.request(
                "setHostState",
                json!({ "focused": focused, "runtimeConfig": { "apiBaseUrl": api, "requestHeaders": {} } }),
                Duration::from_secs(30),
            );
        })
        .await
    }
}

fn connect(launch: &Launch) -> Result<(u64, bool), String> {
    let _lifecycle = LIFECYCLE.lock().map_err(|_| "server lifecycle: lock poisoned")?;
    if service().lock().map(|service| service.ending.is_some()).unwrap_or(true) {
        return Err("the app is quitting".into());
    }
    let config = server_config(&launch.settings_path);
    let launch_key = launch_key(&launch.settings_path, &config);
    let (mut session, mut started_here) = connect_or_start(launch, &launch_key)?;
    let first = service().lock().map(|service| !service.recovering && !service.started_here).unwrap_or(false);
    if launch.attached && first && !started_here {
        stop_session(&session)
            .map_err(|error| format!("a server left running for this profile would not stop: {error}"))?;
        wait_until_gone(launch, session, Instant::now() + STOP_DEADLINE);
        (session, started_here) = connect_or_start(launch, &launch_key)?;
        if !started_here {
            return Err("a server left running for this profile still owns it".into());
        }
    }
    let token = service().lock().map(|service| service.token.clone()).unwrap_or_default();
    session.request("trustClientToken", json!({ "token": token }), Duration::from_secs(30))?;
    let port = session
        .info()
        .get("port")
        .and_then(Value::as_u64)
        .filter(|port| (1..=65535).contains(port))
        .ok_or("the OpenChamber server did not start: no valid port")?;
    let notified =
        session.request("takeSessionsNotifiedWithoutMain", Value::Null, Duration::from_secs(10)).unwrap_or(Value::Null);
    update(|service| {
        service.session = Some(session);
        service.started_here |= started_here;
        let ids = notified.as_array().into_iter().flatten().filter_map(Value::as_str);
        service.helper_sessions.extend(ids.take(500).map(str::to_owned));
    });
    Ok((port, !started_here))
}

fn connect_or_start(launch: &Launch, launch_key: &str) -> Result<(Arc<Session>, bool), String> {
    let deadline = Instant::now() + START_TIMEOUT;
    let mut replacements = 0;
    let mut started_here = false;
    let session = loop {
        let session = match handshake(launch) {
            Ok(session) => session,
            Err(_) => {
                started_here = true;
                start_and_attach(launch, deadline)?
            }
        };
        let info = session.info();
        let state = session.state();
        let replaceable = info.get("buildId").and_then(Value::as_str) != Some(launch.build_id.as_str())
            || info.get("launchKey").and_then(Value::as_str) != Some(launch_key);
        if (state != "ready" && state != "starting" || replaceable) && Instant::now() > deadline {
            return Err("the OpenChamber server did not start in time".into());
        }
        if state == "stopping" {
            wait_until_gone(launch, session, deadline);
        } else if replaceable {
            replacements += 1;
            if replacements > MAX_REPLACEMENTS {
                return Err(format!(
                    "the OpenChamber server keeps coming back as another build ({})",
                    info.get("buildId").and_then(Value::as_str).unwrap_or_default()
                ));
            }
            let _ = stop_session(&session);
            wait_until_gone(launch, session, deadline);
        } else {
            break session;
        }
    };
    while !session.closed.load(Ordering::SeqCst) && session.state() == "starting" && Instant::now() < deadline {
        std::thread::sleep(CONNECT_POLL);
    }
    let info = session.info();
    if session.closed.load(Ordering::SeqCst)
        || session.state() != "ready"
        || info.get("port").and_then(Value::as_u64).is_none()
    {
        let reason = info.get("error").and_then(Value::as_str).map(str::to_owned).unwrap_or_else(|| session.state());
        return Err(format!("the OpenChamber server did not start: {reason}"));
    }
    Ok((session, started_here))
}

fn wait_until_gone(launch: &Launch, session: Arc<Session>, deadline: Instant) {
    session.close();
    while Instant::now() < deadline {
        let Ok(next) = handshake(launch) else { return };
        if next.state() != "stopping" {
            next.close();
            return;
        }
        next.close();
        std::thread::sleep(CONNECT_POLL);
    }
}

fn start_and_attach(launch: &Launch, deadline: Instant) -> Result<Arc<Session>, String> {
    let exited = Arc::new(AtomicBool::new(false));
    spawn_service(launch, exited.clone())?;
    loop {
        if let Ok(session) = handshake(launch) {
            return Ok(session);
        }
        if Instant::now() > deadline {
            return Err("the OpenChamber server did not start in time".into());
        }
        if exited.swap(false, Ordering::SeqCst) {
            spawn_service(launch, exited.clone())?;
        }
        std::thread::sleep(CONNECT_POLL);
    }
}

fn stop_session(session: &Session) -> Result<(), String> {
    #[cfg(not(windows))]
    let Some(pid) = session.info().get("pid").and_then(Value::as_i64).filter(|pid| *pid > 1) else {
        return Err("the OpenChamber server did not report a valid process ID".into());
    };
    let deadline = Instant::now() + STOP_DEADLINE;
    #[cfg(windows)]
    let stopped = || session.process.stopped();
    #[cfg(not(windows))]
    let stopped = || !is_alive(pid);
    let _ = session.request("shutdown", Value::Null, SHUTDOWN_REQUEST_TIMEOUT);
    while !stopped() && Instant::now() < deadline {
        std::thread::sleep(CONNECT_POLL);
    }
    if !stopped() {
        #[cfg(windows)]
        session.process.terminate().map_err(|error| error.to_string())?;
        #[cfg(not(windows))]
        kill_tree(pid);
        return Err("the OpenChamber server did not stop in time".into());
    }
    Ok(())
}

fn on_lost(lost: &Arc<Session>) {
    let start = {
        let Ok(mut service) = service().lock() else { return };
        let ours = service.session.as_ref().is_some_and(|session| Arc::ptr_eq(session, lost));
        if !ours || service.ending.is_some() {
            return;
        }
        service.session = None;
        let start = !service.recovering;
        service.recovering = true;
        service.phase = "recovering";
        start
    };
    notify_change();
    if start {
        std::thread::spawn(recover);
    }
}

fn recover() {
    let mut attempt = 0usize;
    let finished = loop {
        let Some((launch, port)) =
            service().lock().ok().filter(|service| service.ending.is_none()).and_then(|mut service| {
                let now = Instant::now();
                while service.restarts.front().is_some_and(|at| now.duration_since(*at) > RESTART_WINDOW) {
                    service.restarts.pop_front();
                }
                if service.restarts.len() >= RESTARTS_PER_WINDOW {
                    return None;
                }
                service.restarts.push_back(now);
                service.launch.clone().map(|launch| (launch, service.port))
            })
        else {
            break false;
        };
        std::thread::sleep(Duration::from_millis(RESTART_DELAYS_MS[attempt.min(RESTART_DELAYS_MS.len() - 1)]));
        attempt += 1;
        if service().lock().map(|service| service.ending.is_some()).unwrap_or(true) {
            break false;
        }
        match connect(&launch) {
            Ok((next, _)) if Some(next) != port => {
                update(|service| service.port_changed = true);
                break false;
            }
            Ok(_) => break true,
            Err(error) => update(|service| service.error = Some(error)),
        }
    };
    update(|service| {
        service.recovering = false;
        service.phase = if finished {
            "ready"
        } else if service.ending.is_some() {
            "stopped"
        } else {
            "failed"
        };
        if !finished && service.error.is_none() {
            service.error = Some("the OpenChamber server keeps stopping".into());
        }
    });
}

#[cfg(any(unix, windows))]
fn handshake(launch: &Launch) -> Result<Arc<Session>, String> {
    let stream = Stream::connect(&control_endpoint(&launch.user_data)?).map_err(|error| error.to_string())?;
    authenticate_control(stream, &launch.user_data)
}

#[cfg(any(unix, windows))]
fn authenticate_control(stream: Stream, user_data: &Path) -> Result<Arc<Session>, String> {
    stream.set_read_timeout(Some(HANDSHAKE_TIMEOUT)).map_err(|error| error.to_string())?;
    let mut reader = BufReader::new(stream.try_clone().map_err(|error| error.to_string())?);
    let writer = Mutex::new(stream);
    let challenge = read_message(&mut reader)?.ok_or("the server closed the control channel")?;
    if challenge.get("t").and_then(Value::as_str) != Some("challenge") {
        return Err("the server did not send its challenge".into());
    }
    let server_nonce = challenge
        .get("nonce")
        .and_then(Value::as_str)
        .filter(|nonce| !nonce.is_empty())
        .ok_or("challenge without a nonce")?;
    let key = std::fs::read_to_string(run_dir(user_data).join("server.key")).map_err(|error| error.to_string())?;
    let key = key.trim().to_owned();
    let client_nonce = new_nonce();
    write_line(
        &writer,
        &json!({ "t": "hello", "protocol": PROTOCOL_VERSION, "nonce": client_nonce,
            "proof": proof_for(&key, "client", server_nonce), "role": "main" }),
    )?;
    let reply = read_message(&mut reader)?.ok_or("the server closed the control channel")?;
    match reply.get("t").and_then(Value::as_str) {
        Some("welcome") => {
            let proof = reply.get("proof").and_then(Value::as_str).unwrap_or_default();
            if !same_bytes(proof.as_bytes(), proof_for(&key, "server", &client_nonce).as_bytes()) {
                return Err("the server failed to prove it belongs to this profile".into());
            }
        }
        Some("refused") => {
            return Err(format!(
                "the server refused the connection: {}",
                reply.get("reason").and_then(Value::as_str).unwrap_or_default()
            ));
        }
        _ => return Err("the server did not answer the handshake".into()),
    }
    let info = reply.get("info").cloned().unwrap_or(Value::Null);
    #[cfg(windows)]
    let process = {
        let pipe = writer.lock().map_err(|_| "control: lock poisoned")?;
        let pid = pipe.peer_pid();
        if info.get("pid").and_then(Value::as_u64) != Some(u64::from(pid)) {
            return Err("the server's process does not own this control pipe".into());
        }
        ServiceProcess::open(pid).map_err(|error| error.to_string())?
    };
    writer.lock().map_err(|_| "control: lock poisoned")?.set_read_timeout(None).map_err(|error| error.to_string())?;
    let session = Arc::new(Session {
        writer,
        pending: Mutex::default(),
        next_id: AtomicU64::new(1),
        info: Mutex::new(info),
        closed: AtomicBool::new(false),
        #[cfg(windows)]
        process,
    });
    let reading = session.clone();
    std::thread::spawn(move || read_loop(reading, reader));
    Ok(session)
}

#[cfg(not(any(unix, windows)))]
fn handshake(_launch: &Launch) -> Result<Arc<Session>, String> {
    Err("The app's own server is not available on this platform".into())
}

fn read_loop(session: Arc<Session>, mut reader: BufReader<Stream>) {
    while let Ok(Some(message)) = read_message(&mut reader) {
        match message.get("t").and_then(Value::as_str) {
            Some("res") => {
                let Some(id) = message.get("id").and_then(Value::as_u64) else { continue };
                let entry = session.pending.lock().ok().and_then(|mut pending| pending.remove(&id));
                if let Some(entry) = entry {
                    let result = if message.get("ok").and_then(Value::as_bool) == Some(true) {
                        Ok(message.get("value").cloned().unwrap_or(Value::Null))
                    } else {
                        Err(message.get("error").and_then(Value::as_str).unwrap_or("control request failed").to_owned())
                    };
                    let _ = entry.send(result);
                }
            }
            Some("req") => {
                let id = message.get("id").cloned().unwrap_or(Value::Null);
                let method = message.get("method").and_then(Value::as_str).unwrap_or_default().to_owned();
                match method.as_str() {
                    "sshForward.open" => {
                        let host = message.pointer("/params/hostId").and_then(Value::as_str).unwrap_or_default();
                        let port = crate::ssh::ready_forward_port(host);
                        let _ =
                            write_line(&session.writer, &json!({ "t": "res", "id": id, "ok": true, "value": port }));
                    }
                    "updater.check" | "updater.install" | "updater.restart" => {
                        let weak = Arc::downgrade(&session);
                        update(|service| {
                            service.next_request += 1;
                            let token = service.next_request;
                            service.asked.insert(token, (weak, id.clone()));
                            service.requests.push_back(json!({ "token": token.to_string(), "method": method }));
                        });
                    }
                    _ => {
                        let _ = write_line(
                            &session.writer,
                            &json!({ "t": "res", "id": id, "ok": false, "error": format!("unknown method {method}") }),
                        );
                    }
                }
            }
            Some("event") if message.get("name").and_then(Value::as_str) == Some("state") => {
                if let Some(data) = message.get("data").filter(|data| data.get("pid").is_some())
                    && let Ok(mut info) = session.info.lock()
                {
                    *info = data.clone();
                }
                notify_change();
            }
            Some("event") if message.get("name").and_then(Value::as_str) == Some("notification") => {
                if let Some(data) = message.get("data").filter(|data| data.is_object()) {
                    update(|service| {
                        if !service.session.as_ref().is_some_and(|active| Arc::ptr_eq(active, &session)) {
                            return;
                        }
                        if service.notifications.len() >= 32 {
                            service.notifications.pop_front();
                        }
                        service.notifications.push_back(data.clone());
                    });
                }
            }
            _ => {}
        }
    }
    session.closed.store(true, Ordering::SeqCst);
    if let Ok(mut pending) = session.pending.lock() {
        for (_, entry) in pending.drain() {
            let _ = entry.send(Err("the server closed the control channel".into()));
        }
    }
    on_lost(&session);
}

fn read_message(reader: &mut impl BufRead) -> Result<Option<Value>, String> {
    loop {
        let mut line = String::new();
        let read = reader.by_ref().take(MAX_LINE_BYTES + 1).read_line(&mut line).map_err(|error| error.to_string())?;
        if read == 0 {
            return Ok(None);
        }
        if read as u64 > MAX_LINE_BYTES {
            return Err("control message too large".into());
        }
        if line.trim().is_empty() {
            continue;
        }
        let value: Value = serde_json::from_str(line.trim()).map_err(|_| "invalid control message".to_owned())?;
        if !value.get("t").is_some_and(Value::is_string) {
            return Err("invalid control message".into());
        }
        return Ok(Some(value));
    }
}

fn write_line(writer: &Mutex<Stream>, message: &Value) -> Result<(), String> {
    let mut stream = writer.lock().map_err(|_| "control: lock poisoned")?;
    let mut line = message.to_string();
    line.push('\n');
    stream.write_all(line.as_bytes()).map_err(|error| error.to_string())
}

fn spawn_service(launch: &Launch, exited: Arc<AtomicBool>) -> Result<(), String> {
    let logs = launch.logs_dir();
    std::fs::create_dir_all(&logs).map_err(|error| format!("The server's log folder: {error}"))?;
    let log_path = logs.join("server.log");
    if std::fs::metadata(&log_path).map(|meta| meta.len()).unwrap_or(0) > SERVER_LOG_MAX_BYTES {
        let _ = std::fs::rename(&log_path, logs.join("server.old.log"));
    }
    let log =
        std::fs::OpenOptions::new().create(true).append(true).open(&log_path).map_err(|error| error.to_string())?;
    let log_err = log.try_clone().map_err(|error| error.to_string())?;
    let run = run_dir_ready(&launch.user_data)?;
    let shell_env = shell_env::write_for_service(&run, &new_nonce());
    let mut command = Command::new(launch.runtime());
    command
        .args(["--title=OpenChamber Server", "--max-semi-space-size=4", "--heap-growing-percent=50"])
        .args(if launch.attached { vec!["--import".to_owned(), parent_watchdog()] } else { Vec::new() })
        .arg(launch.entry())
        .envs(launch_env(launch))
        .env("OPENCHAMBER_SERVICE_LOGIN_SHELL_ENV", shell_env)
        .stdin(Stdio::null())
        .stdout(log)
        .stderr(log_err);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0200);
    }
    let mut child = command.spawn().map_err(|error| format!("could not start the OpenChamber server: {error}"))?;
    update(|service| service.started_here = true);
    std::thread::spawn(move || {
        let _ = child.wait();
        exited.store(true, Ordering::SeqCst);
    });
    Ok(())
}

fn registry_id(launch: &Launch) -> String {
    sha256_hex(
        json!([
            std::env::current_exe().map(|exe| exe.display().to_string()).unwrap_or_default(),
            launch.user_data.display().to_string()
        ])
        .to_string()
        .as_bytes(),
    )
}

fn opencode_cwd() -> String {
    std::env::var("OPENCHAMBER_OPENCODE_CWD")
        .ok()
        .map(|cwd| cwd.trim().to_owned())
        .filter(|cwd| !cwd.is_empty())
        .or_else(|| home_dir().map(|home| home.display().to_string()))
        .unwrap_or_default()
}

fn notifier_path(launch: &Launch) -> PathBuf {
    launch.server_dir.join(if cfg!(target_os = "macos") {
        "notifier/OpenChamber Notifications.app/Contents/MacOS/OpenChamber Notifications"
    } else if cfg!(windows) {
        "notifier/openchamber-notifier.exe"
    } else {
        "notifier/openchamber-notifier"
    })
}

/// A module Node loads before the service (`--import`) while the server is
/// attached: once the app is gone (its parent process changed or no longer
/// exists), the service stops as on SIGTERM, whatever Keep working says, as
/// Electron's server in main dies with the app.
fn parent_watchdog() -> String {
    let script = format!(
        "const parent={};const first=process.ppid;const gone=()=>{{if(process.ppid!==first)return true;try{{process.kill(parent,0);return false}}catch(e){{return e.code==='ESRCH'}}}};setInterval(()=>{{if(gone())process.kill(process.pid,'SIGTERM')}},1000).unref();",
        std::process::id()
    );
    format!("data:text/javascript;base64,{}", crate::open_in::base64(script.as_bytes()))
}

fn launch_env(launch: &Launch) -> Vec<(String, String)> {
    let dist = launch.server_dir.join("web");
    let extensions = launch.server_dir.join("built-in-extensions");
    let path = |value: &Path| value.display().to_string();
    let notifier = notifier_path(launch);
    let mut env: Vec<(String, String)> = vec![
        ("ELECTRON_RUN_AS_NODE".into(), "1".into()),
        ("OPENCHAMBER_SERVICE_USER_DATA".into(), path(&launch.user_data)),
        ("OPENCHAMBER_SERVICE_SETTINGS_PATH".into(), path(&launch.settings_path)),
        ("OPENCHAMBER_DATA_DIR".into(), launch.settings_path.parent().map(path).unwrap_or_default()),
        ("OPENCHAMBER_SERVICE_APP_VERSION".into(), launch.app_version.clone()),
        ("OPENCHAMBER_SERVICE_BUILD_ID".into(), launch.build_id.clone()),
        ("OPENCHAMBER_SERVICE_PACKAGED".into(), if launch.packaged { "1" } else { "0" }.into()),
        ("OPENCHAMBER_SERVICE_RESOURCES_PATH".into(), path(&launch.server_dir)),
        ("OPENCHAMBER_SERVICE_DIST_DIR".into(), path(&dist)),
        ("OPENCHAMBER_SERVICE_REGISTRY_ID".into(), registry_id(launch)),
        ("OPENCHAMBER_SERVICE_OPENCODE_CWD".into(), opencode_cwd()),
        (
            "OPENCHAMBER_SERVICE_BUILTIN_EXTENSIONS_DIR".into(),
            if extensions.is_dir() { path(&extensions) } else { String::new() },
        ),
        ("OPENCHAMBER_SERVICE_LOGIN_SHELL_ENV".into(), String::new()),
        ("OPENCHAMBER_SERVICE_KEEP_RUNNING".into(), "0".into()),
        ("OPENCHAMBER_SERVICE_LEASE_GRACE_MS".into(), if launch.attached { "1000" } else { "10000" }.into()),
        ("OPENCHAMBER_SERVICE_BOOTSTRAP_AFTER_MAIN_ATTACH".into(), if cfg!(windows) { "1" } else { "0" }.into()),
        ("OPENCHAMBER_SERVICE_NOTIFIER".into(), if notifier.is_file() { path(&notifier) } else { String::new() }),
        ("OPENCHAMBER_SERVICE_APP_ID".into(), if cfg!(windows) { "dev.openchamber.nsh" } else { "OpenChamber" }.into()),
    ];
    if let Some(home) = &launch.opencode_home {
        for (name, part) in [
            ("XDG_DATA_HOME", "data"),
            ("XDG_CONFIG_HOME", "config"),
            ("XDG_STATE_HOME", "state"),
            ("XDG_CACHE_HOME", "cache"),
        ] {
            env.push((name.into(), path(&home.join(part))));
        }
    }
    env
}

pub(crate) fn server_dir() -> Option<PathBuf> {
    if let Some(dir) =
        std::env::var_os("OPENCHAMBER_NSH_SERVER_DIR").map(PathBuf::from).filter(|dir| !dir.as_os_str().is_empty())
    {
        return dir.join("service.mjs").is_file().then_some(dir);
    }
    let exe = std::env::current_exe().ok()?;
    let base = exe.parent()?;
    let dir = if cfg!(target_os = "macos") {
        base.parent()?.join("Resources").join(SERVER_FOLDER)
    } else {
        base.join(SERVER_FOLDER)
    };
    dir.join("service.mjs").is_file().then_some(dir)
}

fn launch_for(packaged: bool, app_version: &str, real_opencode_data: bool) -> Result<Launch, String> {
    let server_dir = server_dir().ok_or("This build does not carry the OpenChamber server")?;
    let user_data = nsh_core::data_dir().ok_or("The app has no data folder")?;
    let user_data = launch_path(&user_data)?;
    let entry = server_dir.join("service.mjs");
    let settings = settings_path_in_mode(packaged, real_opencode_data);
    seed_own_settings(&settings)?;
    let opencode_home = match opencode_home_for(crate::secure_store::app_id(), &settings, real_opencode_data) {
        Some(home) => {
            for part in ["data", "config", "state", "cache"] {
                private_dir(&home.join(part)).map_err(|error| format!("OpenCode's own data folder: {error}"))?;
            }
            Some(launch_path(&home)?)
        }
        None => None,
    };
    Ok(Launch {
        opencode_home,
        build_id: build_id(app_version, &entry),
        user_data,
        settings_path: launch_path(&settings)?,
        server_dir,
        app_version: app_version.to_owned(),
        packaged,
        attached: attached_mode(packaged),
    })
}

/// Whether the server runs attached to the app, as the Electron app decides
/// between its service and the server in main (`isServerServiceEnabled`):
/// `OPENCHAMBER_DESKTOP_SERVICE=1` or `0` wins; otherwise packaged builds
/// keep a service, except the AppImage, whose mount point goes when the app
/// quits.
fn attached_mode(packaged: bool) -> bool {
    match std::env::var("OPENCHAMBER_DESKTOP_SERVICE").as_deref() {
        Ok("1") => false,
        Ok("0") => true,
        _ => !packaged || (cfg!(target_os = "linux") && std::env::var_os("APPIMAGE").is_some()),
    }
}

fn launch_path(path: &Path) -> Result<PathBuf, String> {
    let path = std::path::absolute(path).map_err(|error| error.to_string())?;
    #[cfg(windows)]
    {
        let value = path.to_str().ok_or("The app's path is not a Unicode path")?;
        if let Some(share) = value.strip_prefix(r"\\?\UNC\") {
            return Ok(PathBuf::from(format!(r"\\{share}")));
        }
        if let Some(path) = value.strip_prefix(r"\\?\") {
            return Ok(PathBuf::from(path));
        }
    }
    Ok(path)
}

fn build_id(app_version: &str, entry: &Path) -> String {
    let Ok(bytes) = std::fs::read(entry) else { return app_version.to_owned() };
    let server = std::fs::read(entry.with_file_name("server-build.json"))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .and_then(|value| {
            value
                .get("server")
                .and_then(Value::as_str)
                .filter(|server| !server.is_empty())
                .map(|server| format!("+{server}"))
        })
        .unwrap_or_default();
    format!("{app_version}+{}{server}", &sha256_hex(&bytes)[..12])
}

fn launch_key(settings_path: &Path, config: &ServerConfig) -> String {
    let key = json!([
        settings_path.display().to_string(),
        config.bind_host,
        config.ui_password.clone().unwrap_or_default(),
        config.lan_active
    ]);
    sha256_hex(key.to_string().as_bytes())[..16].to_owned()
}

fn settings_path(packaged: bool) -> PathBuf {
    settings_path_in_mode(packaged, false)
}

fn settings_path_in_mode(packaged: bool, real_opencode_data: bool) -> PathBuf {
    settings_path_for(
        std::env::var("OPENCHAMBER_DATA_DIR").ok(),
        crate::secure_store::app_id(),
        nsh_core::data_dir(),
        home_dir().unwrap_or_default(),
        packaged,
        real_opencode_data,
    )
}

fn settings_path_for(
    env_dir: Option<String>,
    app_id: Option<&str>,
    data_dir: Option<PathBuf>,
    home: PathBuf,
    packaged: bool,
    real_opencode_data: bool,
) -> PathBuf {
    let own = app_id != Some(SHARED_SETTINGS_APP_ID);
    // The OpenCode data choice of a build with its own settings has a settings folder of its own:
    // the path is part of the launch key both ends compute, so switching it replaces a running
    // server, also under OPENCHAMBER_DATA_DIR.
    let in_mode = |dir: PathBuf| if own && real_opencode_data { dir.join("real-opencode") } else { dir };
    if let Some(dir) = env_dir.map(|dir| dir.trim().to_owned()).filter(|dir| !dir.is_empty()) {
        return in_mode(PathBuf::from(dir)).join("settings.json");
    }
    if own {
        let base = match data_dir {
            Some(dir) => dir.join("openchamber-settings"),
            None => home.join(".config").join(format!("openchamber-{}", app_id.unwrap_or("unknown-app"))),
        };
        return in_mode(base).join("settings.json");
    }
    home.join(".config").join(if packaged { "openchamber" } else { "openchamber-dev" }).join("settings.json")
}

/// OpenCode's data for the server: the user's own (`None`) for the release app
/// or when the app asked for it, else a folder beside the build's own settings,
/// empty at first, so a test build never runs a second server over the user's
/// live OpenCode sessions and keys by accident.
fn opencode_home_for(app_id: Option<&str>, settings: &Path, real_opencode_data: bool) -> Option<PathBuf> {
    if app_id == Some(SHARED_SETTINGS_APP_ID) || real_opencode_data {
        return None;
    }
    Some(settings.parent().unwrap_or(settings).join("opencode-data"))
}

/// A build with its own settings starts on its own port the first time.
fn seed_own_settings(path: &Path) -> Result<(), String> {
    if crate::secure_store::app_id() == Some(SHARED_SETTINGS_APP_ID) || path.exists() {
        return Ok(());
    }
    mutate_settings(path, |root| {
        root.insert("desktopLocalPort".into(), json!(OWN_SETTINGS_FIRST_PORT));
    })
}

fn read_settings(path: &Path) -> Map<String, Value> {
    std::fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .and_then(|value| value.as_object().cloned())
        .unwrap_or_default()
}

fn mutate_settings(path: &Path, apply: impl FnOnce(&mut Map<String, Value>)) -> Result<(), String> {
    let mut root = match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice::<Value>(&bytes)
            .ok()
            .and_then(|value| value.as_object().cloned())
            .ok_or_else(|| format!("{} is not valid JSON", path.display()))?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Map::new(),
        Err(error) => return Err(format!("The settings could not be read: {error}")),
    };
    apply(&mut root);
    if let Some(dir) = path.parent() {
        private_dir(dir).map_err(|error| error.to_string())?;
    }
    let temporary = path.with_extension(format!("json.{}.tmp", std::process::id()));
    let bytes = serde_json::to_vec_pretty(&root).map_err(|error| error.to_string())?;
    let written = write_private(&temporary, &bytes).and_then(|()| std::fs::rename(&temporary, path));
    if written.is_err() {
        let _ = std::fs::remove_file(&temporary);
    }
    written.map_err(|error| error.to_string())
}

/// The settings hold the UI password: their folder, when made here, and the
/// file are the user's alone, as `settings-publication.ts` writes them.
fn private_dir(dir: &Path) -> std::io::Result<()> {
    let mut builder = std::fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(dir)
}

fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut file = options.open(path)?;
    #[cfg(unix)]
    file.set_permissions(std::os::unix::fs::PermissionsExt::from_mode(0o600))?;
    file.write_all(bytes)?;
    file.sync_all()
}

fn server_config(settings_path: &Path) -> ServerConfig {
    let settings = read_settings(settings_path);
    let lan_enabled = settings.get("desktopLanAccessEnabled").and_then(Value::as_bool) == Some(true);
    let password =
        settings.get("desktopUiPassword").and_then(Value::as_str).map(str::trim).unwrap_or_default().to_owned();
    let blocked = lan_enabled && (enterprise::network_access_blocked() || password.is_empty());
    let lan_active = lan_enabled && !blocked;
    ServerConfig {
        bind_host: if lan_active { "0.0.0.0" } else { "127.0.0.1" },
        ui_password: (!password.is_empty()).then_some(password),
        lan_active,
    }
}

fn blocked_reason() -> Option<&'static str> {
    let attached = service().lock().ok().and_then(|service| service.launch.as_ref().map(|launch| launch.attached));
    if !DesktopServer::supported() || attached.unwrap_or_else(|| attached_mode(true)) {
        return Some("unsupported");
    }
    if std::env::var_os("APPIMAGE").is_some() {
        return Some("appimage");
    }
    if enterprise::background_server_blocked() {
        return Some("policy");
    }
    None
}

fn keeps_running() -> bool {
    let launch = service().lock().ok().and_then(|service| service.launch.clone());
    let path = launch.map(|launch| launch.settings_path).unwrap_or_else(|| settings_path(true));
    blocked_reason().is_none() && read_settings(&path).get(KEEP_RUNNING_SETTING).and_then(Value::as_bool) != Some(false)
}

fn run_dir(user_data: &Path) -> PathBuf {
    user_data.join("run")
}

fn run_dir_ready(user_data: &Path) -> Result<PathBuf, String> {
    let dir = run_dir(user_data);
    std::fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700)).map_err(|error| error.to_string())?;
    }
    Ok(dir)
}

#[cfg(windows)]
fn control_endpoint(user_data: &Path) -> Result<PathBuf, String> {
    let resolved = std::path::absolute(user_data).map_err(|error| error.to_string())?;
    let resolved = resolved.to_str().ok_or("The app's data folder is not a Unicode path")?;
    let normalized = resolved.strip_prefix(r"\\?\").unwrap_or(resolved);
    let hash = sha256_hex(normalized.as_bytes());
    Ok(PathBuf::from(format!(r"\\.\pipe\openchamber-server-{}", &hash[..16])))
}

#[cfg(unix)]
fn control_endpoint(user_data: &Path) -> Result<PathBuf, String> {
    let resolved = std::path::absolute(user_data).map_err(|error| error.to_string())?;
    let hash = sha256_hex(resolved.display().to_string().as_bytes())[..16].to_owned();
    let in_user_data = run_dir(&resolved).join("server.sock");
    if in_user_data.as_os_str().len() <= UNIX_SOCKET_PATH_LIMIT {
        return Ok(in_user_data);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let uid = unsafe { libc::getuid() };
        let dir = PathBuf::from(format!("/tmp/openchamber-{uid}"));
        let meta = std::fs::symlink_metadata(&dir).map_err(|error| error.to_string())?;
        if !meta.is_dir() || meta.uid() != uid {
            return Err(format!("{} belongs to someone else", dir.display()));
        }
        Ok(dir.join(format!("{hash}.sock")))
    }
    #[cfg(not(unix))]
    Err(format!("No control endpoint for {hash}"))
}

#[cfg(not(target_arch = "wasm32"))]
mod crypto {
    use super::base64url;

    pub(super) fn proof_for(key: &str, role: &str, nonce: &str) -> String {
        let key = ring::hmac::Key::new(ring::hmac::HMAC_SHA256, key.as_bytes());
        base64url(ring::hmac::sign(&key, format!("{role}:{nonce}").as_bytes()).as_ref())
    }

    pub(super) fn same_bytes(left: &[u8], right: &[u8]) -> bool {
        left.len() == right.len() && left.iter().zip(right).fold(0u8, |acc, (a, b)| acc | (a ^ b)) == 0
    }

    pub(super) fn random_bytes<const N: usize>() -> [u8; N] {
        use ring::rand::SecureRandom;
        let mut bytes = [0u8; N];
        ring::rand::SystemRandom::new().fill(&mut bytes).expect("the system's random source");
        bytes
    }

    pub(super) fn new_nonce() -> String {
        base64url(&random_bytes::<24>())
    }

    pub(super) fn new_client_token() -> String {
        format!("oc_client_desktop_{}", base64url(&random_bytes::<32>()))
    }

    pub(super) fn sha256_hex(bytes: &[u8]) -> String {
        ring::digest::digest(&ring::digest::SHA256, bytes).as_ref().iter().map(|byte| format!("{byte:02x}")).collect()
    }
}

#[cfg(target_arch = "wasm32")]
mod crypto {
    pub(super) fn proof_for(_key: &str, _role: &str, _nonce: &str) -> String {
        String::new()
    }

    pub(super) fn same_bytes(_left: &[u8], _right: &[u8]) -> bool {
        false
    }

    pub(super) fn new_nonce() -> String {
        String::new()
    }

    pub(super) fn new_client_token() -> String {
        String::new()
    }

    pub(super) fn sha256_hex(_bytes: &[u8]) -> String {
        "0".repeat(64)
    }
}

use crypto::{new_client_token, new_nonce, proof_for, same_bytes, sha256_hex};

fn base64url(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (u32::from(chunk[0]) << 16)
            | (u32::from(*chunk.get(1).unwrap_or(&0)) << 8)
            | u32::from(*chunk.get(2).unwrap_or(&0));
        for (index, shift) in [18, 12, 6, 0].into_iter().enumerate() {
            if index <= chunk.len() {
                out.push(TABLE[((n >> shift) & 63) as usize] as char);
            }
        }
    }
    out
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

#[cfg(unix)]
fn is_alive(pid: i64) -> bool {
    let Ok(pid) = libc::pid_t::try_from(pid) else { return false };
    if unsafe { libc::kill(pid, 0) } == 0 {
        return true;
    }
    std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
}

#[cfg(not(unix))]
fn is_alive(_pid: i64) -> bool {
    false
}

#[cfg(unix)]
fn kill_tree(pid: i64) {
    let Ok(pid) = libc::pid_t::try_from(pid) else { return };
    unsafe {
        libc::kill(-pid, libc::SIGKILL);
        libc::kill(pid, libc::SIGKILL);
    }
}

#[cfg(not(unix))]
fn kill_tree(_pid: i64) {}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::{
        ServerConfig, base64url, launch_key, opencode_home_for, proof_for, same_bytes, settings_path_for, sha256_hex,
    };

    #[test]
    fn a_build_with_its_own_settings_keeps_opencode_apart_unless_asked() {
        let settings = PathBuf::from("/d/openchamber-settings/settings.json");
        assert_eq!(opencode_home_for(Some("dev.openchamber.nsh"), &settings, false), None);
        assert_eq!(opencode_home_for(Some("dev.openchamber.nsh"), &settings, true), None);
        assert_eq!(
            opencode_home_for(Some("dev.openchamber.nsh.testbuild"), &settings, false),
            Some(PathBuf::from("/d/openchamber-settings/opencode-data"))
        );
        assert_eq!(
            opencode_home_for(None, &settings, false),
            Some(PathBuf::from("/d/openchamber-settings/opencode-data"))
        );
        assert_eq!(opencode_home_for(Some("dev.openchamber.nsh.testbuild"), &settings, true), None);
    }

    #[test]
    fn the_opencode_data_choice_has_its_own_settings_folder() {
        let id = Some("dev.openchamber.nsh.testbuild");
        let data = Some(PathBuf::from("/d"));
        let own = settings_path_for(None, id, data.clone(), PathBuf::from("/h"), true, false);
        let real = settings_path_for(None, id, data, PathBuf::from("/h"), true, true);
        assert_eq!(own, PathBuf::from("/d/openchamber-settings/settings.json"));
        assert_eq!(real, PathBuf::from("/d/openchamber-settings/real-opencode/settings.json"));
        let env_own = settings_path_for(Some("/e".into()), id, None, PathBuf::from("/h"), true, false);
        let env_real = settings_path_for(Some("/e".into()), id, None, PathBuf::from("/h"), true, true);
        assert_eq!(env_own, PathBuf::from("/e/settings.json"));
        assert_eq!(env_real, PathBuf::from("/e/real-opencode/settings.json"));
        let release_env =
            settings_path_for(Some("/e".into()), Some("dev.openchamber.nsh"), None, PathBuf::from("/h"), true, true);
        assert_eq!(release_env, PathBuf::from("/e/settings.json"));
        let release = settings_path_for(
            None,
            Some("dev.openchamber.nsh"),
            Some(PathBuf::from("/d")),
            PathBuf::from("/h"),
            true,
            true,
        );
        assert_eq!(release, PathBuf::from("/h/.config/openchamber/settings.json"));
    }

    #[test]
    fn only_the_release_app_shares_the_users_settings() {
        let home = PathBuf::from("/h");
        let data = Some(PathBuf::from("/d"));
        assert_eq!(
            settings_path_for(None, Some("dev.openchamber.nsh"), data.clone(), home.clone(), true, false),
            PathBuf::from("/h/.config/openchamber/settings.json")
        );
        assert_eq!(
            settings_path_for(None, Some("dev.openchamber.nsh"), data.clone(), home.clone(), false, false),
            PathBuf::from("/h/.config/openchamber-dev/settings.json")
        );
        assert_eq!(
            settings_path_for(None, Some("dev.openchamber.nsh.testbuild"), data.clone(), home.clone(), true, false),
            PathBuf::from("/d/openchamber-settings/settings.json")
        );
        assert_eq!(
            settings_path_for(None, None, data.clone(), home.clone(), true, false),
            PathBuf::from("/d/openchamber-settings/settings.json")
        );
        assert_eq!(
            settings_path_for(None, Some("dev.openchamber.nsh.testbuild"), None, home.clone(), true, false),
            PathBuf::from("/h/.config/openchamber-dev.openchamber.nsh.testbuild/settings.json")
        );
        assert_eq!(
            settings_path_for(Some(" /e ".into()), Some("dev.openchamber.nsh.testbuild"), data, home, true, false),
            PathBuf::from("/e/settings.json")
        );
    }

    #[test]
    fn signs_as_protocol_mjs() {
        assert_eq!(base64url(b"Man"), "TWFu");
        assert_eq!(base64url(b"Ma"), "TWE");
        assert_eq!(base64url(&[0xfb, 0xff]), "-_8");
        assert_eq!(proof_for("k", "client", "n").len(), 43);
        assert!(same_bytes(b"abc", b"abc"));
        assert!(!same_bytes(b"abc", b"abd"));
        assert_eq!(&sha256_hex(b"abc")[..16], "ba7816bf8f01cfea");
    }

    #[test]
    fn keys_the_launch_as_launch_mjs() {
        let config = ServerConfig { bind_host: "127.0.0.1", ui_password: None, lan_active: false };
        let key = launch_key(std::path::Path::new("/s/settings.json"), &config);
        assert_eq!(key, sha256_hex(br#"["/s/settings.json","127.0.0.1","",false]"#)[..16]);
    }
}
