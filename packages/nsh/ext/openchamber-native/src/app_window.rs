//! What each window of the desktop app has of its own in Rust. A window runs its own instance of
//! the app's code (`nsh/desktop`'s `Instances`). The open chat, the side chat and what hangs on them
//! are a window's; the rest is shared by the windows on one server (`sync::connection`).

use std::any::{Any, TypeId};
use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet, VecDeque};
use std::rc::Rc;

use nsh_core::prelude::*;

/// The window the running code is for: its module calls and the tasks they start, and its
/// components. 0 is the app's first one, and the only one on phones and in a page.
pub(crate) fn id() -> u32 {
    if cfg!(any(target_arch = "wasm32", target_os = "ios", target_os = "android")) { 0 } else { nsh_core::element::app_instance() }
}

/// Runs `f` for window `id`.
pub(crate) fn run_for<R>(id: u32, f: impl FnOnce() -> R) -> R {
    if cfg!(any(target_arch = "wasm32", target_os = "ios", target_os = "android")) { f() } else { nsh_core::element::for_app_instance(id, f) }
}

/// What a window other than the first keeps until it closes.
#[derive(Default)]
struct Held {
    values: HashMap<TypeId, Box<dyn Any>>,
    owner: Option<Owner>,
    stops: Vec<Box<dyn FnOnce()>>,
}

thread_local! {
    static HELD: RefCell<HashMap<u32, Held>> = RefCell::default();
    /// Windows that closed. What still runs for one keeps nothing past the update it runs in.
    static GONE: RefCell<HashSet<u32>> = RefCell::default();
}

/// Changes what window `window` keeps.
fn hold<R>(window: u32, f: impl FnOnce(&mut Held) -> R) -> R {
    HELD.with_borrow_mut(|held| {
        let gone = !held.contains_key(&window) && GONE.with_borrow(|gone| gone.contains(&window));
        if gone {
            nsh_core::element::after_render(move || close(window));
        }
        f(held.entry(window).or_default())
    })
}

/// Whether window `id` closed.
pub(crate) fn is_gone(id: u32) -> bool {
    GONE.with_borrow(|gone| gone.contains(&id))
}

/// What window `window` keeps as its `T`, when it asked for one already ([`own`]).
pub(crate) fn kept<T: Clone + 'static>(window: u32) -> Option<T> {
    HELD.with_borrow(|held| held.get(&window)?.values.get(&TypeId::of::<T>())?.downcast_ref::<T>().cloned())
}

/// This window's `T`: `first` in the app's first window, in another one what `make` gave when it
/// first asked. Signals `make` creates live until the window closes.
pub(crate) fn own<T: Clone + 'static>(first: impl FnOnce() -> T, make: impl FnOnce() -> T) -> T {
    let window = id();
    if window == 0 {
        return first();
    }
    kept(window).unwrap_or_else(|| {
        let made = make();
        hold(window, |held| held.values.insert(TypeId::of::<T>(), Box::new(made.clone())));
        made
    })
}

/// Runs `make` under an owner that goes with this window. Only for a window other than the first.
pub(crate) fn owned<T>(make: impl FnOnce() -> T) -> T {
    let window = id();
    let owner = hold(window, |held| *held.owner.get_or_insert_with(Owner::detached));
    owner.run(make)
}

/// [`global`] for a value of the open chat: each window has its own.
pub(crate) fn window_global<G: Default + 'static>() -> Signal<G> {
    own(global::<G>, || owned(|| signal_with(G::default(), SignalEquals::Never)))
}

/// [`Stop`] for a listener in a list all windows share: `f` also runs when the window closes, whose
/// code may be gone before it could stop listening.
pub(crate) fn stop(f: impl FnOnce() + 'static) -> Stop {
    let window = id();
    if window == 0 {
        return Stop::new(f);
    }
    let once = std::rc::Rc::new(RefCell::new(Some(f)));
    let run = move || {
        let f = once.borrow_mut().take();
        if let Some(f) = f { f(); }
    };
    hold(window, |held| held.stops.push(Box::new(run.clone())));
    Stop::new(run)
}

/// Lets go of what window `id` kept. Its views unmount in the same update, so its signals go after it.
pub(crate) fn close(id: u32) {
    let Some(held) = HELD.with_borrow_mut(|held| held.remove(&id)) else { return };
    for stop in held.stops {
        stop();
    }
    if let Some(owner) = held.owner {
        nsh_core::element::after_render(move || owner.dispose());
    }
}

/// A message from another window's code. An empty `text` says that window `from` closed.
#[derive(Clone, Debug, PartialEq, JsObject)]
pub struct WindowMessage {
    /// Its place among all messages of the app: a later one has a higher number.
    pub order: f64,
    pub from: u32,
    pub text: String,
}

#[derive(Default)]
struct Mailbox {
    waiting: VecDeque<WindowMessage>,
    arrived: Rc<tokio::sync::Notify>,
}

thread_local! {
    /// The windows that take messages: the first always, another from its first message on.
    static MAIL: RefCell<HashMap<u32, Mailbox>> = RefCell::default();
    static SENT: Cell<f64> = const { Cell::new(0.0) };
}

fn deliver(from: u32, to: Option<u32>, text: &str) -> f64 {
    let order = SENT.get() + 1.0;
    SENT.set(order);
    MAIL.with_borrow_mut(|mail| {
        for window in [0, from] {
            mail.entry(window).or_default();
        }
        for (_, mailbox) in mail.iter_mut().filter(|(window, _)| **window != from && to.is_none_or(|to| to == **window)) {
            mailbox.waiting.push_back(WindowMessage { order, from, text: text.to_owned() });
            mailbox.arrived.notify_one();
        }
    });
    order
}

/// Tells the others that window `id` closed.
pub(crate) fn left(id: u32) {
    if GONE.with_borrow_mut(|gone| gone.insert(id)) {
        deliver(id, None, "");
        MAIL.with_borrow_mut(|mail| mail.remove(&id));
    }
}

/// From the first use of messages or data files on, a window that goes is let go of.
pub(crate) fn watch() {
    thread_local!(static WATCHED: Cell<bool> = const { Cell::new(false) });
    if !WATCHED.replace(true) {
        #[cfg(not(any(target_arch = "wasm32", target_os = "ios", target_os = "android")))]
        nsh_core::element::on_app_instance_stopped(crate::sync::window_closed);
    }
}

/// Messages between the instances of the app's code, one per window (`nsh/desktop`'s `Instances`).
#[module]
pub struct AppWindows;

#[module]
impl AppWindows {
    /// Sends `text` to window `to`, or to every other one. Returns its place among all messages.
    pub fn post(to: Option<u32>, text: String) -> f64 {
        watch();
        deliver(id(), to, &text)
    }

    /// The messages that came since the last call, oldest first; waits for one.
    pub async fn next() -> Vec<WindowMessage> {
        watch();
        let window = id();
        loop {
            // The code that asked went with its window.
            if GONE.with_borrow(|gone| gone.contains(&window)) {
                return Vec::new();
            }
            let (waiting, arrived) = MAIL.with_borrow_mut(|mail| {
                let mailbox = mail.entry(window).or_default();
                (std::mem::take(&mut mailbox.waiting), mailbox.arrived.clone())
            });
            if !waiting.is_empty() {
                return waiting.into();
            }
            arrived.notified().await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Clone, Default, PartialEq, Debug)]
    struct Shown(u32);

    #[test]
    fn each_window_has_its_own_value_until_it_closes() {
        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
        let mut registry = Registry::new();
        registry.setup(check_windows);
        core.set_components(registry);
    }

    fn check_windows() {
        window_global::<Shown>().set(Shown(1));
        run_for(3, || window_global::<Shown>().set(Shown(3)));
        assert_eq!(global::<Shown>().get_untracked(), Shown(1));
        assert_eq!(run_for(3, || window_global::<Shown>().get_untracked()), Shown(3));

        let stopped = Rc::new(Cell::new(0));
        let count = stopped.clone();
        let _stop = run_for(3, || stop(move || count.set(count.get() + 1)));
        close(3);
        assert_eq!(stopped.get(), 1);
        assert_eq!(run_for(3, || window_global::<Shown>().get_untracked()), Shown(0));
        assert_eq!(window_global::<Shown>().get_untracked(), Shown(1));
        close(3);
    }

    #[test]
    fn a_message_reaches_the_windows_that_are_open() {
        let texts = |window| MAIL.with_borrow_mut(|mail| mail.get_mut(&window).map(|m| m.waiting.drain(..).map(|m| (m.from, m.text)).collect::<Vec<_>>()));
        let first = deliver(3, Some(0), "hello");
        assert!(deliver(4, None, "all") > first);
        assert_eq!(texts(0), Some(vec![(3, "hello".into()), (4, "all".into())]));
        assert_eq!(texts(3), Some(vec![(4, "all".into())]));
        left(3);
        deliver(0, Some(3), "late");
        assert_eq!(texts(3), None);
        assert_eq!(texts(4), Some(vec![(3, String::new())]));
        assert_eq!(texts(0), Some(vec![(3, String::new())]));
        // One that never sent anything is told of once as well.
        left(5);
        left(5);
        assert_eq!(texts(0), Some(vec![(5, String::new())]));
    }

    #[test]
    fn a_closed_window_takes_no_more_messages() {
        left(6);
        let mut next = std::pin::pin!(run_for(6, || async { AppWindows::next().await }));
        let mut cx = std::task::Context::from_waker(std::task::Waker::noop());
        assert!(run_for(6, || next.as_mut().poll(&mut cx)).is_ready());
        deliver(0, None, "late");
        assert!(MAIL.with_borrow(|mail| !mail.contains_key(&6)));
    }
}
