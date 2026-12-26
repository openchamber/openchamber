//! Moves a window from one OpenChamber server to another (`DesktopHostSwitcher.tsx`'s
//! `handleSwitch` in packages/ui). The other windows stay on theirs.
//!
//! The windows on one saved machine share one connection. A window that goes to a machine another
//! one shows joins that connection. When it cannot serve the newcomer (another token, a tunnel on a new port),
//! a new one replaces it and the windows there move along.
//!
//! TSX names a saved machine by its id. Its address, client token and request headers are read
//! here from the app's own files and go to that machine only; TSX never holds them. The old
//! connection stays untouched until the new server has answered, so a switch that fails changes
//! nothing. A server that answers and asks for sign-in is a success: the windows show its sign-in.
//!
//! A window takes its screens down before its connection changes (`leaving`, answered with
//! `ServerSwitch.left`), so no view of the old server asks the new one for anything.

use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};
#[cfg(test)]
use std::future::Future;
use std::time::Duration;

use nsh_core::prelude::*;
use opencode_kit::client::Server;

use super::{app_window, connection, with_store};
use app_window::run_for;

/// How long a window that does not answer holds the switch up.
const LEAVE_LIMIT: Duration = Duration::from_secs(1);
/// How often an entry that keeps changing is read again.
const ATTEMPTS: usize = 3;
const LEAVE_STEP: Duration = Duration::from_millis(10);

/// The server a window shows.
#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct ServerConnection {
    /// Names the connection, no two have the same; 0 until the first switch.
    pub number: f64,
    /// Names this server to the stores that keep data per server.
    pub key: String,
    /// The saved machine's id, `local` for the app's own server.
    pub host: String,
    /// The server's address.
    pub server: String,
    /// Where the engine loads the server's files, when not at `server`: the app's own port in front
    /// of an SSH tunnel.
    pub files: String,
    /// It asks for sign-in.
    pub auth: bool,
    /// It is reached through an SSH tunnel.
    pub ssh: bool,
    /// The window is about to leave this server: take the screens down, then call `left`.
    pub leaving: bool,
}

/// How a switch ended.
#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct SwitchOutcome {
    /// `switched`; `superseded` by a newer choice; otherwise the window stayed where it was:
    /// `unreachable`, `wrong-service`, `incompatible`, `relay`, `policy`, `ssh`, `missing`.
    pub status: String,
    /// What to tell the user beyond the status.
    pub detail: String,
}

impl SwitchOutcome {
    fn new(status: &str) -> Self {
        Self { status: status.into(), detail: String::new() }
    }

    pub(crate) fn refused(status: &str, detail: impl Into<String>) -> Self {
        Self { status: status.into(), detail: detail.into() }
    }
}

/// A machine to connect to, with what goes to it alone.
pub(crate) struct Target {
    pub client: Server,
    pub auth: bool,
    pub ssh: bool,
    /// See `ServerConnection::files`.
    pub files: String,
    /// The id the server gives itself, empty when it gives none.
    pub server_id: String,
    /// Whether all of this still is what the user has saved and the policy allows.
    pub still: Box<dyn Fn() -> bool>,
}

thread_local! {
    /// The last choice made, and the last one of each window.
    static LAST: Cell<u64> = const { Cell::new(0) };
    static CHOICES: RefCell<HashMap<u32, u64>> = RefCell::default();
    /// The choice each window took its screens down for last.
    static LEAVING: RefCell<HashMap<u32, u64>> = RefCell::default();
    /// The windows that follow the connection, and those of them still showing the server being left.
    static FOLLOWING: RefCell<HashSet<u32>> = RefCell::default();
    static SHOWING: RefCell<HashSet<u32>> = RefCell::default();
    /// The number and the machine of each window's `ServerConnection`, for the functions that JS
    /// calls outside of the components, where no signal can be read.
    static NOW: RefCell<HashMap<u32, (f64, String)>> = RefCell::default();
    /// Which server each connection leads to, and the id that one gives itself, empty when it gives none.
    static SERVERS: RefCell<HashMap<u64, (ServerConnection, String)>> = RefCell::default();
}

/// Changing the server while the app runs.
#[module]
pub struct ServerSwitch;

#[module]
impl ServerSwitch {
    /// The server this window shows. A window that reads it answers `leaving` with `left`.
    pub fn connection(_cx: &mut ModuleCx) -> Signal<ServerConnection> {
        FOLLOWING.with_borrow_mut(|windows| windows.insert(app_window::id()));
        shown()
    }

    /// The server window `window` is on, for a window about to open beside it.
    pub fn server_of(window: u32) -> WindowServer {
        let number = connection::of(window);
        let key = SERVERS.with_borrow(|servers| servers.get(&number).map(|(server, _)| server.key.clone())).unwrap_or_default();
        WindowServer { connection: number as f64, host: now_of(window).1, key }
    }

    /// Puts this window, which has just been opened, on `connection`, or on no server until its own
    /// [`Self::switch_to`] when it has ended or the policy no longer allows it. This is its first call:
    /// what it reads before is of the first window's server. Async, because it sets signals and a
    /// plain function runs outside of what they live in.
    pub async fn place(connection: Option<f64>) {
        let window = app_window::id();
        // It closed before this ran, and nothing would take it off the connection again.
        if app_window::is_gone(window) {
            return;
        }
        let number = connection.map_or(0, |number| number as u64);
        let server = SERVERS.with_borrow(|servers| servers.get(&number).map(|(server, _)| server.clone())).unwrap_or_default();
        let allowed = matches!(server.host.as_str(), "" | "local") || !crate::hosts::DesktopHosts::remote_machines_blocked();
        if connection::is_open(number) && allowed {
            super::join_connection(window, number);
            show(server);
        } else {
            super::leave_server(window, 0);
            super::status().set(super::Status::default());
            show(ServerConnection::default());
        }
    }

    /// Whether [`Self::switch_to`] would reach `host` now, `ready` or why not, for a window about to open on it.
    /// An SSH machine is connected for that and stays so.
    pub async fn reach(host: String) -> SwitchOutcome {
        match crate::hosts::switch_target(&host, &|| true).await {
            Ok(_) => SwitchOutcome::new("ready"),
            Err(refusal) => refusal,
        }
    }

    /// Moves this window to the saved machine `host`, or to the app's own server for `local`.
    /// A later call of the same window wins over one still on its way.
    pub async fn switch_to(host: String) -> SwitchOutcome {
        let window = app_window::id();
        if app_window::is_gone(window) {
            return SwitchOutcome::new("superseded");
        }
        let choice = LAST.get() + 1;
        LAST.set(choice);
        CHOICES.with_borrow_mut(|choices| choices.insert(window, choice));
        let newest = move || CHOICES.with_borrow(|choices| choices.get(&window) == Some(&choice));
        for _ in 0..ATTEMPTS {
            let target = match crate::hosts::switch_target(&host, &newest).await {
                Ok(target) => target,
                Err(_) if !newest() => return SwitchOutcome::new("superseded"),
                Err(refusal) => return refusal,
            };
            if !newest() {
                return SwitchOutcome::new("superseded");
            }
            // An entry changed, removed or forbidden meanwhile is read again from the start.
            if !(target.still)() {
                continue;
            }
            let mut moving = moving(window, &host, &target);
            leave(choice, &moving).await;
            // Another window's choice may have shown one of them its server again, or brought one more there.
            for _ in 0..ATTEMPTS {
                let up: Vec<u32> = self::moving(window, &host, &target).into_iter().filter(|window| !is_leaving(*window)).collect();
                if up.is_empty() || !newest() {
                    break;
                }
                leave(choice, &up).await;
                moving.extend(up.into_iter().filter(|window| !moving.contains(window)).collect::<Vec<_>>());
            }
            if !newest() {
                stay(choice, &moving);
                return SwitchOutcome::new("superseded");
            }
            if !(target.still)() {
                stay(choice, &moving);
                continue;
            }
            arrive(window, host, target);
            // One that chose another server while its screens were down.
            stay(choice, &moving);
            return SwitchOutcome::new("switched");
        }
        SwitchOutcome::new("unreachable")
    }

    /// Signs in to the server this window shows with its password, keeps the client token it gives
    /// with that saved machine, and opens the connection again with it. Answers `ok`, `locked`
    /// for a wrong password, `rate-limited` or `error`.
    pub async fn sign_in(password: String, trust_device: bool, install_id: String) -> String {
        let shown = shown().get_untracked();
        let Some(client) = super::hub() else { return "error".into() };
        let status = crate::hosts::sign_in(&shown.host, &client, &server_id(), password, trust_device, install_id).await;
        // The user may have gone to another server while this one was checking the password.
        if status == "ok" && connection::is_current(shown.number as u64) {
            let outcome = Self::switch_to(shown.host).await;
            if !matches!(outcome.status.as_str(), "switched" | "superseded") {
                return "error".into();
            }
        }
        status.into()
    }

    /// Drops a choice still on its way (`Cancel` in the connecting dialog).
    pub fn cancel() {
        CHOICES.with_borrow_mut(|choices| choices.remove(&app_window::id()));
    }

    /// This window no longer shows the server the app is leaving.
    pub fn left() {
        SHOWING.with_borrow_mut(|windows| windows.remove(&app_window::id()));
    }
}

/// Beside which server a new window opens.
#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct WindowServer {
    /// [`ServerSwitch::place`] takes it; no number TSX compares.
    pub connection: f64,
    pub host: String,
    pub key: String,
}

fn is_leaving(window: u32) -> bool {
    run_for(window, || shown().with_untracked(|now| now.leaving))
}

/// The connection that leads to machine `host`, if a window is on it.
fn connection_to(host: &str) -> Option<u64> {
    SERVERS.with_borrow(|servers| servers.iter().filter(|(_, (server, _))| server.host == host).map(|(number, _)| *number).max())
}

/// The connection another window has to the very server `target` is, with the same credentials.
fn shared_with(window: u32, host: &str, target: &Target) -> Option<u64> {
    let number = connection_to(host).filter(|number| connection::of(window) != *number)?;
    // One that gives no id cannot be told from another at its address, but the windows there send
    // that address the same credentials already.
    let same_server = SERVERS.with_borrow(|servers| servers.get(&number).is_some_and(|(_, id)| *id == target.server_id));
    let same_way = connection::run_for(number, || with_store(|store| {
        let (held, new) = (&store.server, &target.client);
        held.is_open() && held.base == new.base && held.auth_header() == new.auth_header() && held.request_headers() == new.request_headers()
    }));
    (same_server && !target.auth && same_way == Some(true)).then_some(number)
}

/// The windows `window`'s choice moves: itself, and those on the same machine when their connection
/// is replaced.
fn moving(window: u32, host: &str, target: &Target) -> Vec<u32> {
    let there = match shared_with(window, host, target) {
        Some(_) => None,
        None => connection_to(host),
    };
    let mut windows = there.map(|number| connection::run_for(number, connection::windows)).unwrap_or_default();
    if !windows.contains(&window) {
        windows.push(window);
    }
    windows
}

/// Asks `windows` to take their screens down for `choice` and waits until they did.
async fn leave(choice: u64, windows: &[u32]) {
    take_down(choice, windows);
    let mut waited = Duration::ZERO;
    while waited < LEAVE_LIMIT && SHOWING.with_borrow(|showing| windows.iter().any(|window| showing.contains(window))) {
        timer(LEAVE_STEP).await;
        waited += LEAVE_STEP;
    }
}

fn take_down(choice: u64, windows: &[u32]) {
    for window in windows {
        LEAVING.with_borrow_mut(|leaving| leaving.insert(*window, choice));
        run_for(*window, || {
            let connection = shown();
            // An earlier choice may have taken it down already; it does not answer twice.
            if !connection.with_untracked(|now| now.leaving) {
                if FOLLOWING.with_borrow(|following| following.contains(window)) {
                    SHOWING.with_borrow_mut(|showing| showing.insert(*window));
                }
                connection.update(|now| now.leaving = true);
            }
        });
    }
}

/// `choice` is over: those of `windows` it took down and did not move show their server again,
/// unless a newer choice is about to move them.
fn stay(choice: u64, windows: &[u32]) {
    for window in windows {
        if LEAVING.with_borrow(|leaving| leaving.get(window) == Some(&choice)) {
            run_for(*window, || {
                let connection = shown();
                if connection.with_untracked(|now| now.leaving) {
                    connection.update(|now| now.leaving = false);
                }
            });
        }
    }
}

/// The server this window shows, as TSX reads it.
fn shown() -> Signal<ServerConnection> {
    app_window::own(global::<ServerConnection>, || {
        let first = SERVERS.with_borrow(|servers| servers.get(&connection::current()).map(|(server, _)| server.clone())).unwrap_or_default();
        app_window::owned(|| signal_with(first, SignalEquals::Never))
    })
}

/// The number and the machine window `window` shows.
fn now_of(window: u32) -> (f64, String) {
    NOW.with_borrow(|all| all.get(&window).or_else(|| all.get(&0)).cloned()).unwrap_or_default()
}

/// Whether this window shows the app's own server, or no switch has happened yet.
pub(crate) fn on_own_server() -> bool {
    matches!(now_of(app_window::id()).1.as_str(), "" | "local")
}

/// Whether any window is on connection `number`.
pub(crate) fn is_open(number: u64) -> bool {
    connection::is_open(number)
}

/// The number of the connection of now; no other connection ever has it.
pub(crate) fn connection_number() -> u64 {
    connection::current()
}

/// The id the server of now gave itself when this connection was made, empty when it gave none.
pub(crate) fn server_id() -> String {
    SERVERS.with_borrow(|servers| servers.get(&connection::current()).map(|(_, id)| id.clone())).unwrap_or_default()
}

/// The server of connection `number` gave itself the new id `id` because the user asked it to: it is
/// the same machine, with the same credentials and drafts.
pub(crate) fn server_renamed(number: u64, id: &str) {
    let renamed = SERVERS.with_borrow_mut(|servers| {
        let (server, held) = servers.get_mut(&number)?;
        let before = std::mem::replace(held, id.to_owned());
        Some((server.host.clone(), before))
    });
    if let Some((host, before)) = renamed.filter(|(_, before)| !before.is_empty()) {
        crate::hosts::server_renamed(&host, &before, id);
    }
}

/// Refuses work that a screen began on another connection than the one of now.
pub(crate) fn same_connection(number: Option<f64>) -> Result<(), String> {
    if number.is_none_or(|number| number == now_of(app_window::id()).0) { Ok(()) } else { Err(MOVED.into()) }
}

pub(crate) const MOVED: &str = "The window moved to another server";

/// Puts `window` on `target`, which is machine `host`.
fn arrive(window: u32, host: String, target: Target) {
    // Who else is there may have changed while the screens went down.
    if let Some(number) = shared_with(window, &host, &target) {
        super::join_connection(window, number);
        if let Some((server, _)) = SERVERS.with_borrow(|servers| servers.get(&number).cloned()) {
            run_for(window, || show(server));
        }
        // It may be waiting for its next attempt, and this server has just answered.
        Server::wake_reconnects();
        connection::run_for(number, connection::retry).notify_one();
        return;
    }
    let windows = moving(window, &host, &target);
    let key = crate::hosts::runtime_key(&host, &target.server_id);
    let server = target.client.base.clone();
    let number = super::connect_client(target.client, String::new(), &windows);
    let connection = ServerConnection { number: number as f64, key, host, server, files: target.files, auth: target.auth, ssh: target.ssh, leaving: false };
    SERVERS.with_borrow_mut(|servers| servers.insert(number, (connection.clone(), target.server_id)));
    for window in windows {
        run_for(window, || show(connection.clone()));
    }
}

/// The app's own connection at launch, which no window chose. It keeps the number 0 for TSX.
pub(super) fn started(number: u64, host: &str, server: &str) {
    let connection = ServerConnection { key: host.into(), host: host.into(), server: server.into(), ..ServerConnection::default() };
    SERVERS.with_borrow_mut(|servers| servers.insert(number, (connection, String::new())));
}

/// Shows this window `connection`.
pub(crate) fn show(connection: ServerConnection) {
    NOW.with_borrow_mut(|all| all.insert(app_window::id(), (connection.number, connection.host.clone())));
    shown().set(connection);
}

pub(super) fn connection_ended(number: u64) {
    SERVERS.with_borrow_mut(|servers| servers.remove(&number));
}

pub(super) fn window_closed(window: u32) {
    FOLLOWING.with_borrow_mut(|windows| windows.remove(&window));
    SHOWING.with_borrow_mut(|windows| windows.remove(&window));
    CHOICES.with_borrow_mut(|choices| choices.remove(&window));
    LEAVING.with_borrow_mut(|leaving| leaving.remove(&window));
    NOW.with_borrow_mut(|all| all.remove(&window));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn in_app(check: fn()) {
        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
        let mut registry = Registry::new();
        registry.setup(check);
        core.set_components(registry);
    }

    #[test]
    fn a_choice_that_lost_does_not_put_the_screens_back_under_the_newer_one() {
        in_app(|| {
            let leaving = || global::<ServerConnection>().with_untracked(|now| now.leaving);
            FOLLOWING.with_borrow_mut(|windows| windows.insert(0));
            take_down(1, &[0]);
            SHOWING.with_borrow_mut(HashSet::clear);
            take_down(2, &[0]);
            assert!(SHOWING.with_borrow(HashSet::is_empty), "the windows are down already and answer once");
            stay(1, &[0]);
            assert!(leaving());
            stay(2, &[0]);
            assert!(!leaving());
        });
    }

    fn go(window: u32, host: &str, token: &str, server_id: &str) -> f64 {
        arrive(window, host.into(), Target {
            client: Server::anonymous("http://127.0.0.1:9").with_authorization(&format!("Bearer {token}")),
            auth: false,
            ssh: false,
            files: String::new(),
            server_id: server_id.into(),
            still: Box::new(|| true),
        });
        now_of(window).0
    }

    fn token_of(window: u32) -> Option<String> {
        run_for(window, || with_store(|store| store.server.auth_header().map(str::to_owned))).flatten()
    }

    fn state_of(window: u32) -> String {
        run_for(window, || super::super::status().get_untracked().state)
    }

    fn place(window: u32, connection: Option<f64>) {
        let mut placing = std::pin::pin!(ServerSwitch::place(connection));
        let mut cx = std::task::Context::from_waker(std::task::Waker::noop());
        assert!(run_for(window, || placing.as_mut().poll(&mut cx)).is_ready());
    }

    fn close(windows: &[u32]) {
        for window in windows {
            super::super::window_closed(*window);
        }
        connection::end(connection::of(0));
    }

    #[test]
    fn windows_on_two_servers_keep_to_their_own() {
        in_app(|| {
            let (a, b) = (go(0, "a", "of-a", "one"), go(3, "b", "of-b", "two"));
            assert_ne!(a, b);
            assert_eq!((token_of(0).as_deref(), token_of(3).as_deref()), (Some("Bearer of-a"), Some("Bearer of-b")));
            assert_eq!((shown().get_untracked().host, run_for(3, || shown().get_untracked().host)), ("a".into(), "b".into()));

            // What B sends is for the window there, also while the first window does the work.
            let (on_a, on_b) = (connection::of(0), connection::of(3));
            run_for(0, || connection::run_for(on_b, || super::super::update_status(|now| now.state = "of b".into())));
            assert_eq!(state_of(3), "of b");
            assert_ne!(state_of(0), "of b");
            run_for(3, || super::super::workspace::fill_for_test());
            assert!(super::super::workspace::is_empty_for_test());
            assert!(run_for(3, || !super::super::workspace::is_empty_for_test()));

            // Work of the first window that began on its server is refused on the other's.
            assert!(run_for(3, || same_connection(Some(a))).is_err());
            assert!(run_for(3, || same_connection(Some(b))).is_ok());

            // The first window goes to B too: one connection, with what that server has given already.
            assert_eq!(go(0, "b", "of-b", "two"), b);
            assert!(!connection::is_open(on_a));
            assert_eq!((token_of(0).as_deref(), state_of(0).as_str()), (Some("Bearer of-b"), "of b"));
            assert!(!super::super::workspace::is_empty_for_test());

            // And leaves it to the other one.
            go(0, "a", "of-a", "one");
            assert!(connection::is_open(on_b));
            assert_eq!((state_of(3).as_str(), token_of(3).as_deref()), ("of b", Some("Bearer of-b")));
            assert!(super::super::workspace::is_empty_for_test());
            super::super::window_closed(3);
            assert!(!connection::is_open(on_b));
            assert_eq!(token_of(0).as_deref(), Some("Bearer of-a"));
            close(&[]);
        });
    }

    #[test]
    fn a_connection_with_other_credentials_or_another_server_is_not_shared() {
        in_app(|| {
            // A window only joins a connection it is not on yet, so it comes from elsewhere each time.
            let first = go(0, "a", "old", "one");
            go(3, "b", "of-b", "b");
            let renewed = go(3, "a", "new", "one");
            assert_ne!(first, renewed);
            assert_eq!((now_of(0).0, token_of(0).as_deref()), (renewed, Some("Bearer new")), "the windows of one machine go along");
            go(3, "b", "of-b", "b");
            let other = go(3, "a", "new", "two");
            assert_ne!(renewed, other);
            assert_eq!(now_of(0).0, other);
            // One that does not say which it is gets nothing it has not been sent already, but it is not one that did.
            let nameless = go(3, "n", "new", "");
            assert_eq!(go(0, "n", "new", ""), nameless);
            go(3, "a", "new", "one");
            assert_ne!(go(3, "n", "new", "one"), nameless);
            // Another saved machine at the same address.
            assert_ne!(go(3, "a", "new", "one"), now_of(0).0);
            assert_eq!(now_of(0).1, "n");
            close(&[3]);
        });
    }

    #[test]
    fn a_new_window_starts_where_its_opener_is_or_nowhere() {
        in_app(|| {
            go(0, "a", "of-a", "one");
            let b = go(3, "b", "of-b", "two");
            place(5, Some(ServerSwitch::server_of(3).connection));
            assert_eq!((now_of(5), token_of(5).as_deref()), ((b, "b".into()), Some("Bearer of-b")));
            // Its first reads may come before it says where it belongs.
            assert_eq!(token_of(6).as_deref(), Some("Bearer of-a"));
            run_for(6, || super::super::workspace::fill_for_test());
            place(6, None);
            assert_eq!((now_of(6), token_of(6), state_of(6)), ((0.0, String::new()), None, String::new()));
            assert!(run_for(6, super::super::workspace::is_empty_for_test));
            assert_eq!(ServerSwitch::server_of(3), WindowServer { connection: connection::of(3) as f64, host: "b".into(), key: run_for(3, || shown().get_untracked().key) });
            let ended = connection::begin();
            connection::end(ended);
            place(7, Some(ended as f64));
            assert_eq!((now_of(7), token_of(7)), ((0.0, String::new()), None), "a server left meanwhile is not asked for");
            assert_eq!(connection::of(7), 0);
            let of_b = connection::of(3);
            app_window::left(8);
            place(8, Some(of_b as f64));
            assert_eq!(connection::of(8), 0, "a window closed before it was placed holds no connection");
            super::super::window_closed(3);
            assert_eq!(token_of(5).as_deref(), Some("Bearer of-b"), "the opener's leaving ends nothing for the others");
            super::super::window_closed(5);
            assert!(!connection::is_open(of_b));
            close(&[6, 7]);
        });
    }

    #[test]
    fn what_outlives_a_switch_sends_nothing_after_it() {
        let number = connection::begin();
        connection::put(0, number);
        let client = super::super::while_connected(Server::anonymous("http://127.0.0.1:9"));
        assert!(client.is_open());
        connection::end(number);
        assert!(!client.is_open());
    }

    #[test]
    fn work_of_an_earlier_connection_is_refused_at_the_same_address() {
        in_app(|| {
            let go = || arrive(0, "local".into(), Target {
                client: Server::anonymous("http://127.0.0.1:9"),
                auth: false,
                ssh: false,
                files: String::new(),
                server_id: String::new(),
                still: Box::new(|| true),
            });
            go();
            let old = global::<ServerConnection>().get_untracked().number;
            assert!(same_connection(Some(old)).is_ok());
            go();
            assert!(same_connection(None).is_ok());
            assert_eq!(same_connection(Some(old)), Err(MOVED.into()));

            let base = Some("http://127.0.0.1:9".to_owned());
            let mut write = std::pin::pin!(crate::routes::Routes::request("POST".into(), "/api/session".into(), Vec::new(), None, base.clone(), Some(old)));
            let mut cx = std::task::Context::from_waker(std::task::Waker::noop());
            assert!(matches!(write.as_mut().poll(&mut cx), std::task::Poll::Ready(Err(error)) if error == MOVED));
            assert_eq!(crate::routes::Routes::open_stream("/api/fs/raw".into(), Vec::new(), base, Some(old)), Err(MOVED.into()));
            // This Mac's server is restarting while another one is on screen: that one is not asked instead.
            assert!(on_own_server());
            show(ServerConnection { host: "b".into(), ..global::<ServerConnection>().get_untracked() });
            assert_eq!(crate::routes::Routes::open_work_stream(), Err("not connected".into()));
            assert!(crate::dev_tunnel::DevTunnel::open("http://127.0.0.1:8".into(), 3000, "host".into(), "{}".into()).is_err());
        });
    }

    #[test]
    fn the_events_of_a_server_the_app_left_are_not_asked_for_again() {
        in_app(|| {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let number = super::super::connect_client(Server::anonymous(&format!("http://{}", listener.local_addr().unwrap())), String::new(), &[0]);
            drop(listener.accept().unwrap());
            drop(listener.accept().unwrap());
            connection::end(number);
            listener.set_nonblocking(true).unwrap();
            // A request that was on its way at the switch may still come, much later on a busy machine.
            // Asking again would go on at least once a second and never leave two seconds of quiet.
            let ends = || (0..15).any(|_| {
                std::thread::sleep(Duration::from_secs(2));
                let quiet = listener.accept().is_err();
                while listener.accept().is_ok() {}
                quiet
            });
            assert!(ends(), "the old server is asked again and again");
            Server::wake_reconnects();
            assert!(ends(), "the old server is asked again after a wake");
        });
    }

    #[cfg(unix)]
    #[test]
    fn a_password_for_a_server_behind_ssh_waits_for_its_own_tunnel() {
        in_app(|| {
            let url = "http://127.0.0.1:9";
            crate::ssh::hold_tunnel("signed", "ssh box", url);
            let wanted = || true;
            let mut opening = std::pin::pin!(crate::ssh::open_tunnel("signed", &wanted));
            let mut cx = std::task::Context::from_waker(std::task::Waker::noop());
            let std::task::Poll::Ready(Ok(way)) = opening.as_mut().poll(&mut cx) else { panic!("the tunnel is up") };
            arrive(0, "signed".into(), Target {
                client: Server::anonymous(url).while_open(move || (way.open)()),
                auth: true,
                ssh: true,
                files: String::new(),
                server_id: "s".into(),
                still: Box::new(|| true),
            });
            crate::ssh::end_tunnel("signed");
            // The same machine again, on the same port: the sign-in on screen is the old tunnel's.
            crate::ssh::hold_tunnel("signed", "ssh other", url);
            let mut signing = std::pin::pin!(ServerSwitch::sign_in("secret".into(), false, "install".into()));
            assert!(matches!(signing.as_mut().poll(&mut cx), std::task::Poll::Ready(answer) if answer == "error"));
            crate::ssh::end_tunnel("signed");
        });
    }

    #[cfg(unix)]
    #[test]
    fn a_program_that_takes_the_port_of_ssh_after_the_look_and_before_the_connection_gets_no_credential() {
        in_app(|| {
            use crate::ssh::{TestSsh, end_tunnel, open_tunnel, told};
            use std::{net::TcpListener, sync::{Arc, Mutex}};
            let runtime = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
            // ssh ends at once, or has let go of its port and still lives.
            for (ends, socket) in [(true, false), (true, true), (false, false), (false, true)] {
                let ssh = TestSsh::start("race", "ssh box", 0);
                let way = runtime.block_on(open_tunnel("race", &|| true)).ok().unwrap();
                let taken: Arc<Mutex<Option<TcpListener>>> = Arc::default();
                let (stranger, held, here) = (taken.clone(), Mutex::new(Some(ssh)), std::thread::current().id());
                // Asked after the tunnel's own condition, which has just said yes.
                let client = crate::hosts::host_client(&way, "client-secret", "{}", "").while_open(move || {
                    if std::thread::current().id() == here && let Some(mut ssh) = held.lock().unwrap().take() {
                        if ends { end_tunnel("race") } else { ssh.let_go_of_the_port() }
                        *stranger.lock().unwrap() = Some(TcpListener::bind(("127.0.0.1", ssh.port)).unwrap());
                    }
                    true
                });
                let refused = if socket {
                    arrive(0, "race".into(), Target {
                        client,
                        auth: false,
                        ssh: true,
                        files: String::new(),
                        server_id: "s".into(),
                        still: Box::new(|| true),
                    });
                    let url = format!("ws{}/api/terminal/ws?oc_url_token=url-secret", &way.url["http".len()..]);
                    let opening = crate::routes::Routes::terminal_socket(url, None, System::default());
                    runtime.block_on(async { tokio::time::timeout(Duration::from_secs(10), opening).await }).is_ok_and(|opened| opened.is_err())
                } else {
                    client.forward("GET", "/api/config", &[], None, Duration::from_secs(10), 1024).is_err()
                };
                let stranger = taken.lock().unwrap().take().expect("the port changed hands");
                let (connections, bytes) = told(&stranger);
                assert_eq!(String::from_utf8_lossy(&bytes), "", "ends: {ends}, socket: {socket}");
                assert!(refused);
                assert!(ends || connections > 0, "it was asked through the app's own port");
                if socket {
                    close(&[]);
                }
                if !ends {
                    end_tunnel("race");
                }
            }
        });
    }

    #[test]
    fn what_javascript_asks_outside_of_the_components_needs_no_signals() {
        let refused = Err("not connected".into());
        assert_eq!(crate::routes::Routes::open_stream("/api/fs/raw".into(), Vec::new(), None, Some(0.0)), refused);
        assert_eq!(crate::routes::Routes::open_work_stream(), refused);
    }
}
