//! The newest history page of each session read a moment ago, for the page's own readers.
//! The status figures and the prompt history need the same messages in React's shape:
//! taking them from here saves a second request while the chat opens.

use std::cell::RefCell;
use std::collections::HashMap;
use std::future::Future;
use std::pin::pin;
use std::task::{Poll, Waker};
use std::time::Duration;

use nsh_core::time::Instant;

/// As long as `history-window.ts` calls a page fresh.
const FRESH: Duration = Duration::from_secs(2);
/// A larger answer costs more to parse than a page of part shells costs to ask for.
const LIMIT: usize = 1 << 20;

#[derive(Default)]
struct Address {
    /// Reads sent before the last `forget` or `take` belong to an older round.
    round: u32,
    reads: Vec<u32>,
    kept: Option<(Vec<u8>, Instant)>,
    waiting: Vec<Waker>,
}

thread_local! {
    static ADDRESSES: RefCell<HashMap<String, Address>> = RefCell::default();
}

/// Runs `change` on one address, wakes who waits there, and drops what nobody needs any more.
fn at<T>(url: &str, change: impl FnOnce(&mut Address) -> T) -> T {
    let (result, waiting) = ADDRESSES.with(|all| {
        let mut all = all.borrow_mut();
        let address = all.entry(url.to_owned()).or_default();
        let result = change(address);
        let waiting = std::mem::take(&mut address.waiting);
        all.retain(|_, address| {
            address.kept.take_if(|(_, at)| at.elapsed() >= FRESH);
            address.kept.is_some() || !address.reads.is_empty()
        });
        (result, waiting)
    });
    waiting.into_iter().for_each(Waker::wake);
    result
}

/// One read under way. It ends when this is dropped, whatever became of it.
pub(super) struct Read {
    url: String,
    round: u32,
}

pub(super) fn begin(url: String) -> Read {
    let round = at(&url, |address| {
        address.reads.push(address.round);
        address.round
    });
    Read { url, round }
}

impl Read {
    pub(super) fn keep(self, body: Vec<u8>) {
        at(&self.url, |address| {
            if address.round == self.round {
                address.kept = (body.len() <= LIMIT).then(|| (body, Instant::now()));
            }
        });
    }
}

impl Drop for Read {
    fn drop(&mut self) {
        at(&self.url, |address| {
            if let Some(index) = address.reads.iter().position(|round| *round == self.round) {
                address.reads.swap_remove(index);
            }
        });
    }
}

/// `work` that reads the page at `url` and starts only later, as a task of its own. Who asks for the
/// page before that waits for it. From its start on `work` speaks for itself.
pub(super) fn announced<T>(url: Option<String>, work: impl Future<Output = T>) -> impl Future<Output = T> {
    let mut coming = url.map(begin);
    async move {
        let mut work = pin!(work);
        std::future::poll_fn(|cx| {
            let answer = work.as_mut().poll(cx);
            coming = None;
            answer
        }).await
    }
}

pub(super) fn forget(url: &str) {
    at(url, |address| {
        address.round = address.round.wrapping_add(1);
        address.kept = None;
    });
}

fn take(url: &str, waker: &Waker) -> Poll<Option<String>> {
    ADDRESSES.with(|all| {
        let mut all = all.borrow_mut();
        let Some(address) = all.get_mut(url) else { return Poll::Ready(None) };
        if let Some((body, at)) = address.kept.take() {
            address.round = address.round.wrapping_add(1);
            return Poll::Ready((at.elapsed() < FRESH).then(|| String::from_utf8(body).ok()).flatten());
        }
        if !address.reads.contains(&address.round) {
            return Poll::Ready(None);
        }
        address.waiting.push(waker.clone());
        Poll::Pending
    })
}

/// The page kept last, or the one under way.
pub(super) async fn arriving(url: &str) -> Option<String> {
    std::future::poll_fn(|cx| take(url, cx.waker())).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::task::{Context, Wake};

    fn now(url: &str) -> Poll<Option<String>> {
        take(url, Waker::noop())
    }
    #[derive(Default)]
    struct Count(AtomicUsize);
    impl Wake for Count {
        fn wake(self: Arc<Self>) {
            self.0.fetch_add(1, Ordering::Relaxed);
        }
    }
    fn page(body: &str) -> Poll<Option<String>> {
        Poll::Ready(Some(body.to_owned()))
    }

    #[test]
    fn a_page_is_given_once_and_only_for_its_own_address() {
        begin("one".into()).keep(b"{}".to_vec());
        assert_eq!(now("two"), Poll::Ready(None));
        assert_eq!(now("one"), page("{}"));
        assert_eq!(now("one"), Poll::Ready(None));
        begin("one".into()).keep(vec![b' '; LIMIT + 1]);
        assert_eq!(now("one"), Poll::Ready(None));
    }

    #[test]
    fn a_page_is_waited_for_from_before_its_reader_starts() {
        let mut cx = Context::from_waker(Waker::noop());
        let mut reading = Box::pin(announced(Some("later".into()), async {
            let read = begin("later".into());
            std::future::pending::<()>().await;
            drop(read);
        }));
        assert_eq!(now("later"), Poll::Pending);
        assert!(reading.as_mut().poll(&mut cx).is_pending());
        assert_eq!(now("later"), Poll::Pending);
        drop(reading);
        assert_eq!(now("later"), Poll::Ready(None));
        let mut nothing_to_read = Box::pin(announced(Some("held".into()), std::future::pending::<()>()));
        assert_eq!(now("held"), Poll::Pending);
        assert!(nothing_to_read.as_mut().poll(&mut cx).is_pending());
        assert_eq!(now("held"), Poll::Ready(None));
    }

    #[test]
    fn a_reader_waits_for_the_page_under_way_and_for_no_older_or_failed_one() {
        let (first, other) = (begin("first".into()), begin("other".into()));
        assert_eq!(now("first"), Poll::Pending);
        first.keep(b"1".to_vec());
        assert_eq!(now("first"), page("1"));
        assert_eq!(now("other"), Poll::Pending);
        drop(other);
        assert_eq!(now("other"), Poll::Ready(None));

        let old = begin("first".into());
        forget("first");
        assert_eq!(now("first"), Poll::Ready(None));
        let new = begin("first".into());
        old.keep(b"old".to_vec());
        assert_eq!(now("first"), Poll::Pending);
        new.keep(b"new".to_vec());
        assert_eq!(now("first"), page("new"));
        assert!(ADDRESSES.with(|all| all.borrow().values().all(|address| address.reads.is_empty())));
    }

    #[test]
    fn a_waiting_reader_is_woken_when_the_page_is_there_and_when_its_read_ends_without_one() {
        for answer in [Some(b"1".to_vec()), None] {
            let count = Arc::new(Count::default());
            let waker = Waker::from(count.clone());
            let read = begin("woken".into());
            let mut reader = pin!(arriving("woken"));
            assert_eq!(reader.as_mut().poll(&mut Context::from_waker(&waker)), Poll::Pending);
            let expected = answer.as_ref().map(|_| "1".to_owned());
            match answer {
                Some(body) => read.keep(body),
                None => drop(read),
            }
            assert_eq!(count.0.load(Ordering::Relaxed), 1);
            assert_eq!(reader.as_mut().poll(&mut Context::from_waker(&waker)), Poll::Ready(expected));
        }
    }
}
