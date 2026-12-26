//! Which connection a window's data belongs to.
//!
//! Every connection has a number that is never used again. An address cannot stand in for it: a
//! forwarded SSH port may later lead to another server, and going from one server to another and
//! back gives the same address.
//!
//! Windows on one server share its connection, which ends when the last of them leaves. Two kinds of
//! work follow from that. What a window does for its own chats ends when that window leaves
//! ([`spawn`], [`bound`]). What fills the data the windows share goes on for the others
//! ([`spawn_shared`], [`bound_shared`]): it runs for its connection, whatever became of the window
//! that asked.

use std::cell::{Cell, RefCell};
use std::collections::{BTreeMap, HashMap};
use std::future::{Future, poll_fn};
use std::pin::pin;
use std::rc::Rc;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::task::Poll;
use std::thread::LocalKey;

use tokio::sync::{Notify, oneshot, watch};

use crate::app_window;

struct Line {
    /// Dropped with the connection, which ends the work that watches it.
    alive: watch::Sender<()>,
    /// The same for opencode-kit's threads.
    ended: Arc<AtomicBool>,
    /// Ends a wait before the next attempt to reach the server.
    retry: Rc<Notify>,
}

impl Drop for Line {
    fn drop(&mut self) {
        self.ended.store(true, Ordering::Release);
    }
}

/// A window's stay on a connection.
struct Stay {
    number: u64,
    /// Dropped when the window leaves, which ends its own work.
    here: watch::Sender<()>,
}

thread_local! {
    static LINES: RefCell<HashMap<u64, Line>> = RefCell::default();
    static STAYS: RefCell<BTreeMap<u32, Stay>> = RefCell::default();
    /// The connection the running work is for, when that is not simply its window's.
    static RUNNING_FOR: Cell<Option<u64>> = const { Cell::new(None) };
    /// Whether the running work fills what the windows share ([`spawn_shared`]).
    static SHARED: Cell<bool> = const { Cell::new(false) };
    static LAST: Cell<u64> = const { Cell::new(0) };
}

/// The connection of `window`, 0 before it has one. A window nobody placed goes where the first one is.
pub(super) fn of(window: u32) -> u64 {
    if let Some(number) = STAYS.with_borrow(|stays| stays.get(&window).map(|stay| stay.number)) {
        return number;
    }
    if window != 0 && app_window::is_gone(window) {
        return 0;
    }
    let number = if window == 0 { 0 } else { of(0) };
    put(window, number);
    number
}

/// The number of the connection the running code is for, 0 before the first.
pub(crate) fn current() -> u64 {
    RUNNING_FOR.get().unwrap_or_else(|| of(app_window::id()))
}

pub(crate) fn is_current(number: u64) -> bool {
    current() == number
}

/// The windows on the connection of now, the app's first one first.
pub(super) fn windows() -> Vec<u32> {
    let number = current();
    STAYS.with_borrow(|stays| stays.iter().filter(|(_, stay)| stay.number == number).map(|(window, _)| *window).collect())
}

/// Whether the running code's window is on the connection it runs for. Work may outlast the window.
pub(super) fn window_is_here() -> bool {
    of(app_window::id()) == current()
}

/// The window whose copy of the shared data stands for the connection of now: the running one, or
/// any other when that one closed or went to another server.
pub(super) fn a_window() -> u32 {
    if window_is_here() { app_window::id() } else { windows().first().copied().unwrap_or_else(app_window::id) }
}

/// Runs `f` for connection `number`.
pub(super) fn run_for<R>(number: u64, f: impl FnOnce() -> R) -> R {
    struct Back(Option<u64>);
    impl Drop for Back {
        fn drop(&mut self) {
            RUNNING_FOR.set(self.0);
        }
    }
    let _back = Back(RUNNING_FOR.replace(Some(number)));
    f()
}

/// Moves `window` to connection `number`; its own work for the one before ends. Returns that one's
/// number when no window is left on it.
pub(super) fn put(window: u32, number: u64) -> Option<u64> {
    let left = STAYS.with_borrow_mut(|stays| stays.insert(window, Stay { number, here: watch::channel(()).0 }));
    left_empty(left)
}

/// `window` closed; as [`put`].
pub(super) fn remove(window: u32) -> Option<u64> {
    let left = STAYS.with_borrow_mut(|stays| stays.remove(&window));
    left_empty(left)
}

fn left_empty(left: Option<Stay>) -> Option<u64> {
    // Dropped outside the borrow: it wakes tasks.
    let number = left.map(|stay| stay.number)?;
    let empty = number != 0 && !STAYS.with_borrow(|stays| stays.values().any(|stay| stay.number == number));
    empty.then_some(number)
}

/// Makes the next connection. No window is on it yet.
pub(super) fn begin() -> u64 {
    let number = LAST.get() + 1;
    LAST.set(number);
    LINES.with_borrow_mut(|lines| lines.insert(number, Line { alive: watch::channel(()).0, ended: Arc::default(), retry: Rc::default() }));
    number
}

/// Ends connection `number` and its work.
pub(super) fn end(number: u64) {
    let ended = LINES.with_borrow_mut(|lines| lines.remove(&number));
    // Outside the borrow: it wakes tasks.
    drop(ended);
}

pub(super) fn is_open(number: u64) -> bool {
    LINES.with_borrow(|lines| lines.contains_key(&number))
}

/// Whether the connection of now still is, for another thread to ask.
pub(super) fn lasting() -> impl Fn() -> bool + Send + Sync + 'static {
    let ended = LINES.with_borrow(|lines| lines.get(&current()).map(|line| line.ended.clone()));
    move || ended.as_ref().is_some_and(|ended| !ended.load(Ordering::Acquire))
}

/// What ends a wait of the connection of now before its next attempt. `notify_one` keeps the wake
/// for one whose attempt is still being refused.
pub(super) fn retry() -> Rc<Notify> {
    LINES.with_borrow(|lines| lines.get(&current()).map(|line| line.retry.clone())).unwrap_or_default()
}

/// Runs this window's `work` for the connection of now, and drops it where it waits once the window
/// leaves that connection.
pub(super) fn spawn(work: impl Future<Output = ()> + 'static) {
    nsh_core::prelude::spawn(while_here(work));
}

/// Runs `work` for the connection of now for as long as that lasts. It fills what the windows
/// share, so it writes for each of them and not for the one that asked.
pub(super) fn spawn_shared(work: impl Future<Output = ()> + 'static) {
    let work = while_connected(work);
    // The app's first window: its code runs until the app quits.
    app_window::run_for(0, || nsh_core::prelude::spawn(work));
}

fn while_here(work: impl Future<Output = ()>) -> impl Future<Output = ()> {
    let number = current();
    let here = STAYS.with_borrow(|stays| stays.get(&app_window::id()).filter(|stay| stay.number == number).map(|stay| stay.here.subscribe()));
    until_dropped(number, false, here, work)
}

fn while_connected(work: impl Future<Output = ()>) -> impl Future<Output = ()> {
    let number = current();
    let alive = LINES.with_borrow(|lines| lines.get(&number).map(|line| line.alive.subscribe()));
    until_dropped(number, true, alive, work)
}

/// Puts `SHARED` back, also after work that panics: the app goes on after one.
struct Running(bool);

impl Drop for Running {
    fn drop(&mut self) {
        SHARED.set(self.0);
    }
}

async fn until_dropped(number: u64, shared: bool, watched: Option<watch::Receiver<()>>, work: impl Future<Output = ()>) {
    let mut work = pin!(work);
    let mut work = poll_fn(|cx| {
        let _back = Running(SHARED.replace(shared));
        run_for(number, || work.as_mut().poll(cx))
    });
    // Before the first connection there is nothing to leave.
    let Some(mut watched) = watched else {
        if number == 0 { work.await; }
        return;
    };
    let mut ended = pin!(watched.changed());
    poll_fn(|cx| if ended.as_mut().poll(cx).is_ready() { Poll::Ready(()) } else { pin!(&mut work).poll(cx) }).await;
}

/// The answer of this window's `work`, which TSX awaits, or an error once the window left the
/// connection it began on.
pub(super) async fn bound<T>(work: impl Future<Output = T>) -> Result<T, String> {
    let mut answer = None;
    while_here(async { answer = Some(work.await) }).await;
    answer.ok_or_else(|| super::switch::MOVED.to_owned())
}

/// The same for work that fills what the windows share: it goes on when this window leaves. Work
/// that does so already waits for it in turn.
pub(super) async fn bound_shared<T: 'static>(work: impl Future<Output = T> + 'static) -> Result<T, String> {
    if SHARED.get() {
        return Ok(work.await);
    }
    let (send, answer) = oneshot::channel();
    spawn_shared(async move {
        let _ = send.send(work.await);
    });
    bound(answer).await?.map_err(|_| super::switch::MOVED.to_owned())
}

/// A `T` for each connection, made when first asked for.
pub(super) struct PerLine<T>(RefCell<HashMap<u64, T>>);

impl<T> Default for PerLine<T> {
    fn default() -> Self {
        Self(RefCell::default())
    }
}

/// Reaches the `T` of the connection of now, named as `LocalKey<RefCell<T>>` names it.
pub(super) trait Here<T> {
    fn with_borrow<R>(&'static self, f: impl FnOnce(&T) -> R) -> R;
    fn with_borrow_mut<R>(&'static self, f: impl FnOnce(&mut T) -> R) -> R;
    /// Forgets that of connection `number`.
    fn forget(&'static self, number: u64);
    /// Runs `f` with that of each connection.
    fn each(&'static self, f: impl FnMut(&T));
}

impl<T: Default + 'static> Here<T> for LocalKey<PerLine<T>> {
    fn with_borrow<R>(&'static self, f: impl FnOnce(&T) -> R) -> R {
        self.with_borrow_mut(|value| f(value))
    }

    fn with_borrow_mut<R>(&'static self, f: impl FnOnce(&mut T) -> R) -> R {
        let number = current();
        self.with(|all| f(all.0.borrow_mut().entry(number).or_default()))
    }

    fn forget(&'static self, number: u64) {
        // Dropped outside the borrow.
        let gone = self.with(|all| all.0.borrow_mut().remove(&number));
        drop(gone);
    }

    fn each(&'static self, f: impl FnMut(&T)) {
        self.with(|all| all.0.borrow().values().for_each(f));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::task::{Context, Waker};

    /// Puts the first window on a new connection and ends the one it left.
    fn go() -> u64 {
        let number = begin();
        if let Some(left) = put(0, number) { end(left); }
        number
    }

    #[test]
    fn a_windows_own_work_ends_when_it_leaves_and_shared_work_with_the_last_window() {
        let mut cx = Context::from_waker(Waker::noop());
        let number = go();
        put(3, number);
        let wrote = Rc::new(Cell::new((0, 0)));
        let (own_answer, own_wait) = oneshot::channel::<()>();
        let (answer, wait) = oneshot::channel::<()>();
        let mut own = pin!(while_here({
            let wrote = wrote.clone();
            async move { let _ = own_wait.await; wrote.update(|(own, shared)| (own + 1, shared)); }
        }));
        let mut shared = pin!(while_connected({
            let wrote = wrote.clone();
            async move { let _ = wait.await; wrote.update(|(own, shared)| (own, shared + current())); }
        }));
        assert!(own.as_mut().poll(&mut cx).is_pending() && shared.as_mut().poll(&mut cx).is_pending());

        // The first window goes to another server; the third one stays.
        let next = go();
        assert_eq!((of(0), of(3)), (next, number));
        own_answer.send(()).unwrap();
        answer.send(()).unwrap();
        assert!(own.as_mut().poll(&mut cx).is_ready() && shared.as_mut().poll(&mut cx).is_ready());
        assert_eq!(wrote.get(), (0, number), "the answer for the window that left is dropped, the shared one counts for its connection");

        let mut last = pin!(run_for(number, || while_connected(std::future::pending())));
        assert!(last.as_mut().poll(&mut cx).is_pending());
        assert_eq!(put(3, next), Some(number));
        end(number);
        assert!(last.as_mut().poll(&mut cx).is_ready());
        remove(3);
    }

    #[test]
    fn shared_work_that_loads_more_waits_for_it_without_a_window_there() {
        let mut cx = Context::from_waker(Waker::noop());
        let number = go();
        put(3, number);
        go();
        let (loaded, loading) = oneshot::channel::<()>();
        let mut work = pin!(run_for(number, || while_connected(async {
            assert_eq!(bound_shared(async { loading.await.is_ok() }).await, Ok(true));
        })));
        assert!(work.as_mut().poll(&mut cx).is_pending());
        loaded.send(()).unwrap();
        assert!(work.as_mut().poll(&mut cx).is_ready());
        remove(3);
    }

    #[test]
    fn shared_work_that_panics_leaves_the_next_work_its_own() {
        let number = go();
        let mut work = Box::pin(run_for(number, || while_connected(async { panic!("on purpose") })));
        let mut cx = Context::from_waker(Waker::noop());
        assert!(std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| work.as_mut().poll(&mut cx))).is_err());
        assert!(!SHARED.get());
        assert_eq!(RUNNING_FOR.get(), None);
    }

    #[test]
    fn a_number_is_never_used_again() {
        let (first, second, back) = (go(), go(), go());
        assert!(!is_current(first) && !is_current(second) && is_current(back));
        assert!(first < second && second < back);
    }

    #[test]
    fn each_connection_has_its_own_value() {
        thread_local!(static VALUES: PerLine<u32> = PerLine::default());
        let first = go();
        put(3, first);
        VALUES.with_borrow_mut(|value| *value = 1);
        go();
        assert_eq!(VALUES.with_borrow(|value| *value), 0);
        assert_eq!(run_for(first, || VALUES.with_borrow(|value| *value)), 1);
        VALUES.forget(first);
        assert_eq!(run_for(first, || VALUES.with_borrow(|value| *value)), 0);
        remove(3);
    }
}
