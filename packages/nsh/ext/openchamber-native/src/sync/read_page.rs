//! The answer of the newest history page read last, for the page's own readers.
//! The status figures and the prompt history need the same messages in React's shape:
//! taking them from here saves a second request while the chat opens.

use std::cell::{Cell, RefCell};
use std::time::Duration;

use nsh_core::time::Instant;

/// As long as `history-window.ts` calls a page fresh.
const FRESH: Duration = Duration::from_secs(2);
/// A larger answer costs more to parse than a page of part shells costs to ask for.
const LIMIT: usize = 1 << 20;

struct Kept {
    url: String,
    body: Vec<u8>,
    at: Instant,
}

thread_local! {
    static KEPT: RefCell<Option<Kept>> = const { RefCell::new(None) };
    static TAKES: Cell<u32> = const { Cell::new(0) };
}

/// What `keep` compares: a read sent before the last `take` may miss what the taker knows of.
pub(super) fn takes() -> u32 {
    TAKES.with(Cell::get)
}

pub(super) fn keep(url: String, body: Vec<u8>, sent_after: u32) {
    if sent_after != takes() {
        return;
    }
    let kept = (body.len() <= LIMIT).then(|| Kept { url, body, at: Instant::now() });
    KEPT.with(|slot| *slot.borrow_mut() = kept);
}

pub(super) fn take(url: &str) -> Option<String> {
    TAKES.with(|takes| takes.set(takes.get().wrapping_add(1)));
    let kept = KEPT.with(|slot| slot.borrow_mut().take_if(|kept| kept.url == url))?;
    (kept.at.elapsed() < FRESH).then(|| String::from_utf8(kept.body).ok()).flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_is_given_once_and_only_for_its_own_address() {
        keep("http://a/one".into(), b"{}".to_vec(), takes());
        assert_eq!(take("http://a/two"), None);
        assert_eq!(take("http://a/one").as_deref(), Some("{}"));
        assert_eq!(take("http://a/one"), None);
        keep("http://a/one".into(), vec![b' '; LIMIT + 1], takes());
        assert_eq!(take("http://a/one"), None);
        let sent_after = takes();
        assert_eq!(take("http://a/one"), None);
        keep("http://a/one".into(), b"{}".to_vec(), sent_after);
        assert_eq!(take("http://a/one"), None);
    }
}
