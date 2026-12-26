//! Which connection the data on screen belongs to.
//!
//! Every connection has a number that is never used again. An address cannot stand in for it: a
//! forwarded SSH port may later lead to another server, and going from one server to another and
//! back gives the same address. Work started for a connection ends with it ([`spawn`]), and an
//! answer that arrives later is recognized by its number ([`is_current`]).
//!
//! A connection belongs to a group of windows. All windows are in one group so far.

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::future::{Future, poll_fn};
use std::pin::pin;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::task::Poll;

use tokio::sync::watch;

struct Line {
    number: u64,
    /// Dropped with the connection, which ends the work that watches it.
    alive: watch::Sender<()>,
    /// The same for opencode-kit's threads.
    ended: Arc<AtomicBool>,
}

impl Drop for Line {
    fn drop(&mut self) {
        self.ended.store(true, Ordering::Release);
    }
}

thread_local! {
    static LINES: RefCell<HashMap<u32, Line>> = RefCell::default();
    static LAST: Cell<u64> = const { Cell::new(0) };
}

/// The group of the window the running code is for.
fn group() -> u32 {
    0
}

/// The number of this window's connection, 0 before the first.
pub(crate) fn current() -> u64 {
    LINES.with_borrow(|lines| lines.get(&group()).map_or(0, |line| line.number))
}

pub(crate) fn is_current(number: u64) -> bool {
    current() == number
}

/// Starts this window's next connection and ends the work of the one before.
pub(super) fn begin() -> u64 {
    let number = LAST.get() + 1;
    LAST.set(number);
    let ended = LINES.with_borrow_mut(|lines| lines.insert(group(), Line { number, alive: watch::channel(()).0, ended: Arc::default() }));
    // Outside the borrow: it wakes tasks.
    drop(ended);
    number
}

/// Whether the connection of now is still the one, for another thread to ask.
pub(super) fn lasting() -> impl Fn() -> bool + Send + Sync + 'static {
    let ended = LINES.with_borrow(|lines| lines.get(&group()).map(|line| line.ended.clone()));
    move || ended.as_ref().is_some_and(|ended| !ended.load(Ordering::Acquire))
}

/// Runs `work` for the connection of now, and drops it where it waits once that connection ends.
pub(super) fn spawn(work: impl Future<Output = ()> + 'static) {
    nsh_core::prelude::spawn(while_connected(work));
}

fn while_connected(work: impl Future<Output = ()>) -> impl Future<Output = ()> {
    let alive = LINES.with_borrow(|lines| lines.get(&group()).map(|line| line.alive.subscribe()));
    async move {
        let Some(mut alive) = alive else { return work.await };
        let mut ended = pin!(alive.changed());
        let mut work = pin!(work);
        poll_fn(|cx| {
            if ended.as_mut().poll(cx).is_ready() { Poll::Ready(()) } else { work.as_mut().poll(cx) }
        })
        .await;
    }
}

/// The answer of `work`, which TSX awaits, or an error once the connection it began on ended.
pub(super) async fn bound<T>(work: impl Future<Output = T>) -> Result<T, String> {
    let mut answer = None;
    while_connected(async { answer = Some(work.await) }).await;
    answer.ok_or_else(|| super::switch::MOVED.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::rc::Rc;
    use std::task::{Context, Waker};

    #[test]
    fn work_of_a_connection_ends_with_it() {
        let mut cx = Context::from_waker(Waker::noop());
        begin();
        let wrote = Rc::new(Cell::new(false));
        let (answer, wait) = tokio::sync::oneshot::channel::<()>();
        let mut late = pin!(while_connected({
            let wrote = wrote.clone();
            async move {
                let _ = wait.await;
                wrote.set(true);
            }
        }));
        assert!(late.as_mut().poll(&mut cx).is_pending());
        begin();
        // The old server answers after the switch.
        answer.send(()).unwrap();
        assert!(late.as_mut().poll(&mut cx).is_ready());
        assert!(!wrote.get());

        let mut next = pin!(while_connected({
            let wrote = wrote.clone();
            async move { wrote.set(true) }
        }));
        assert!(next.as_mut().poll(&mut cx).is_ready());
        assert!(wrote.get());
    }

    #[test]
    fn a_number_is_never_used_again() {
        let first = begin();
        let second = begin();
        let back = begin();
        assert!(!is_current(first) && !is_current(second) && is_current(back));
        assert!(first < second && second < back);
    }
}
