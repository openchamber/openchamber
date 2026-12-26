//! Moves the running app from one OpenChamber server to another (`DesktopHostSwitcher.tsx`'s
//! `handleSwitch` in packages/ui, for every window at once).
//!
//! TSX names a saved machine by its id. Its address, client token and request headers are read
//! here from the app's own files and go to that machine only; TSX never holds them. The old
//! connection stays untouched until the new server has answered, so a switch that fails changes
//! nothing. A server that answers and asks for sign-in is a success: the windows show its sign-in.
//!
//! The windows take their screens down before the connection changes (`leaving`, answered with
//! `ServerSwitch.left`), so no view of the old server asks the new one for anything.

use std::cell::{Cell, RefCell};
use std::collections::HashSet;
#[cfg(test)]
use std::future::Future;
use std::time::Duration;

use nsh_core::prelude::*;
use opencode_kit::client::Server;

use super::{app_window, connection};

/// How long a window that does not answer holds the switch up.
const LEAVE_LIMIT: Duration = Duration::from_secs(1);
/// How often an entry that keeps changing is read again.
const ATTEMPTS: usize = 3;
const LEAVE_STEP: Duration = Duration::from_millis(10);

/// The server the windows show.
#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct ServerConnection {
    /// Grows with every connection; 0 until the first switch.
    pub number: f64,
    /// Names this server to the stores that keep data per server.
    pub key: String,
    /// The saved machine's id, `local` for the app's own server.
    pub host: String,
    /// The server's address.
    pub server: String,
    /// It asks for sign-in.
    pub auth: bool,
    /// It is reached through an SSH tunnel.
    pub ssh: bool,
    /// The app is about to leave this server: take the screens down, then call `left`.
    pub leaving: bool,
}

/// How a switch ended.
#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct SwitchOutcome {
    /// `switched`; `superseded` by a newer choice; otherwise the app stayed where it was:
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
    /// The id the server gives itself, empty when it gives none.
    pub server_id: String,
    /// Whether all of this still is what the user has saved and the policy allows.
    pub still: Box<dyn Fn() -> bool>,
}

thread_local! {
    static CHOICE: Cell<u64> = const { Cell::new(0) };
    /// The choice the windows took their screens down for last.
    static LEAVING: Cell<u64> = const { Cell::new(0) };
    /// The windows that follow the connection, and those of them still showing the server being left.
    static FOLLOWING: RefCell<HashSet<u32>> = RefCell::default();
    static SHOWING: RefCell<HashSet<u32>> = RefCell::default();
    /// The number and the machine of `ServerConnection`, for the functions that JS calls outside of
    /// the components, where no signal can be read.
    static NOW: RefCell<(f64, String)> = RefCell::default();
}

/// Changing the server while the app runs.
#[module]
pub struct ServerSwitch;

#[module]
impl ServerSwitch {
    /// The server this window shows. A window that reads it answers `leaving` with `left`.
    pub fn connection(_cx: &mut ModuleCx) -> Signal<ServerConnection> {
        FOLLOWING.with_borrow_mut(|windows| windows.insert(app_window::id()));
        global()
    }

    /// Moves every window to the saved machine `host`, or to the app's own server for `local`.
    /// A later call wins over one still on its way.
    pub async fn switch_to(host: String) -> SwitchOutcome {
        let choice = CHOICE.get() + 1;
        CHOICE.set(choice);
        let newest = move || CHOICE.get() == choice;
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
            leave(choice).await;
            if !newest() {
                stay(choice);
                return SwitchOutcome::new("superseded");
            }
            if !(target.still)() {
                stay(choice);
                continue;
            }
            arrive(host, target);
            return SwitchOutcome::new("switched");
        }
        SwitchOutcome::new("unreachable")
    }

    /// Signs in to the server the windows show with its password, keeps the client token it gives
    /// with that saved machine, and opens the connection again with it. Answers `ok`, `locked`
    /// for a wrong password, `rate-limited` or `error`.
    pub async fn sign_in(password: String, trust_device: bool, install_id: String) -> String {
        let shown = global::<ServerConnection>().get_untracked();
        let Some(client) = super::hub() else { return "error".into() };
        let status = crate::hosts::sign_in(&shown.host, &client, password, trust_device, install_id).await;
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
        CHOICE.set(CHOICE.get() + 1);
    }

    /// This window no longer shows the server the app is leaving.
    pub fn left() {
        SHOWING.with_borrow_mut(|windows| windows.remove(&app_window::id()));
    }
}

/// Asks the windows to take their screens down for `choice` and waits until they did.
async fn leave(choice: u64) {
    take_down(choice);
    let mut waited = Duration::ZERO;
    while waited < LEAVE_LIMIT && SHOWING.with_borrow(|showing| !showing.is_empty()) {
        timer(LEAVE_STEP).await;
        waited += LEAVE_STEP;
    }
}

fn take_down(choice: u64) {
    LEAVING.set(choice);
    let connection = global::<ServerConnection>();
    // An earlier choice may have taken them down already; those windows do not answer twice.
    if !connection.with_untracked(|now| now.leaving) {
        SHOWING.with_borrow_mut(|showing| *showing = FOLLOWING.with_borrow(HashSet::clone));
        connection.update(|now| now.leaving = true);
    }
}

/// `choice` ends without a switch: the windows show this server again, unless a newer choice is
/// about to replace it.
fn stay(choice: u64) {
    if LEAVING.get() == choice {
        global::<ServerConnection>().update(|now| now.leaving = false);
    }
}

/// Whether the windows show the app's own server, or no switch has happened yet.
pub(crate) fn on_own_server() -> bool {
    NOW.with_borrow(|(_, host)| matches!(host.as_str(), "" | "local"))
}

/// The number of the connection of now; no other connection ever has it.
pub(crate) fn connection_number() -> u64 {
    connection::current()
}

/// Refuses work that a screen began on another connection than the one of now.
pub(crate) fn same_connection(number: Option<f64>) -> Result<(), String> {
    if number.is_none_or(|number| NOW.with_borrow(|(now, _)| number == *now)) { Ok(()) } else { Err(MOVED.into()) }
}

pub(crate) const MOVED: &str = "The app moved to another server";

fn arrive(host: String, target: Target) {
    let server = target.client.base.clone();
    super::connect_client(target.client, String::new());
    show(ServerConnection {
        number: connection::current() as f64,
        key: crate::hosts::runtime_key(&host, &target.server_id),
        host,
        server,
        auth: target.auth,
        ssh: target.ssh,
        leaving: false,
    });
}

pub(crate) fn show(connection: ServerConnection) {
    NOW.set((connection.number, connection.host.clone()));
    global::<ServerConnection>().set(connection);
}

pub(super) fn window_closed(window: u32) {
    FOLLOWING.with_borrow_mut(|windows| windows.remove(&window));
    SHOWING.with_borrow_mut(|windows| windows.remove(&window));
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
            take_down(1);
            SHOWING.with_borrow_mut(HashSet::clear);
            take_down(2);
            assert!(SHOWING.with_borrow(HashSet::is_empty), "the windows are down already and answer once");
            stay(1);
            assert!(leaving());
            stay(2);
            assert!(!leaving());
        });
    }

    #[test]
    fn what_outlives_a_switch_sends_nothing_after_it() {
        connection::begin();
        let client = super::super::while_connected(Server::anonymous("http://127.0.0.1:9"));
        assert!(client.is_open());
        connection::begin();
        assert!(!client.is_open());
    }

    #[test]
    fn work_of_an_earlier_connection_is_refused_at_the_same_address() {
        in_app(|| {
            let go = || arrive("local".into(), Target {
                client: Server::anonymous("http://127.0.0.1:9"),
                auth: false,
                ssh: false,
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
            super::super::connect_client(Server::anonymous(&format!("http://{}", listener.local_addr().unwrap())), String::new());
            drop(listener.accept().unwrap());
            drop(listener.accept().unwrap());
            connection::begin();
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
            arrive("signed".into(), Target {
                client: Server::anonymous(url).while_open(move || (way.open)()),
                auth: true,
                ssh: true,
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

    #[test]
    fn what_javascript_asks_outside_of_the_components_needs_no_signals() {
        let refused = Err("not connected".into());
        assert_eq!(crate::routes::Routes::open_stream("/api/fs/raw".into(), Vec::new(), None, Some(0.0)), refused);
        assert_eq!(crate::routes::Routes::open_work_stream(), refused);
    }
}
