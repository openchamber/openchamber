//! The Markdown a text part shows, for whoever draws it: `PartText` in the
//! engine and the page's own elements (`page_markdown.rs`).

use std::borrow::Cow;
use std::cell::RefCell;

use nsh_core::prelude::*;

use super::image_rows::fence_image_rows;
use super::model::Part;
use super::prompt_text::{self, PendingText, PromptNames};
use super::store::{prompt_names, with_part};
use super::stream_commit::{committed_len, is_invisible_text};
use super::ui_blocks::{Drawn, fence_blocks};

/// Which part is read, and what its drawer can draw.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PartTextQuery {
    pub part_id: SharedString,
    /// `"assistant"`, `"user"` or `"reasoning"`.
    pub variant: SharedString,
    /// The skills a prompt's `$name` and `/name` can name.
    pub skill_names: Vec<SharedString>,
    /// The session links of a prompt that show as chips.
    pub session_links: Vec<SharedString>,
    /// The issue and tracker links of a prompt that show as chips.
    pub reference_links: Vec<SharedString>,
    /// The prompt while it is being sent, before the store has it.
    pub pending: Option<PendingText>,
    pub ui_blocks: bool,
    pub diffs: bool,
    pub mermaid: bool,
    pub image_rows: bool,
}

impl PartTextQuery {
    pub fn drawn(&self) -> Drawn {
        Drawn { ui_blocks: self.ui_blocks, diffs: self.diffs, mermaid: self.mermaid }
    }

    pub fn is_user(&self) -> bool {
        self.variant.as_ref() == "user"
    }

    fn is_session(&self, href: &str) -> bool {
        self.session_links.iter().any(|link| link.as_ref() == href)
    }
}

/// A prompt as Markdown, with its chips' links and its diagrams counted.
pub(super) fn prompt_markdown(text: &SharedString, names: &PromptNames, is_session: impl Fn(&str) -> bool) -> SharedString {
    let text = replaced(text, prompt_text::prepare(text, names, is_session));
    replaced(&text, fence_blocks(&text, false, Drawn { mermaid: true, ..Drawn::default() }))
}

/// A reply as Markdown, with the fences and image rows its drawer takes.
pub(super) fn reply_markdown(text: &SharedString, live: bool, drawn: Drawn, image_rows: bool) -> SharedString {
    let text = replaced(text, fence_blocks(text, live, drawn));
    if live || !image_rows { text } else { replaced(&text, fence_image_rows(&text)) }
}

fn replaced(text: &SharedString, changed: Cow<'_, str>) -> SharedString {
    match changed {
        Cow::Borrowed(_) => text.clone(),
        Cow::Owned(changed) => SharedString::from(changed),
    }
}

/// What `query` shows, and whether it still streams. A streaming reply ends at
/// its last committed point (`stream_commit`) and never gets shorter than
/// `shown`; while nothing new is to be seen, `None`.
pub fn part_markdown(query: &PartTextQuery, shown: &mut Option<String>) -> Option<(SharedString, bool)> {
    let names = |names: PromptNames| PromptNames { skills: query.skill_names.clone(), ..names };
    let is_session = |href: &str| query.is_session(href);
    if let Some(pending) = &query.pending {
        let own = names(PromptNames { files: pending.files.clone(), ..PromptNames::default() });
        return Some((prompt_markdown(&pending.text, &own, is_session), false));
    }
    let Some((text, live)) = with_part(&query.part_id, |part| (part.text.clone(), part.live)) else {
        *shown = None;
        return Some((SharedString::default(), false));
    };
    if query.is_user() {
        let own = names(prompt_names(&query.part_id).unwrap_or_default());
        return Some((prompt_markdown(&text.into(), &own, is_session), live));
    }
    let text = if live {
        let committed = &text[..committed_len(&text)];
        if let Some(before) = shown {
            let shorter = committed.encode_utf16().count() < before.encode_utf16().count();
            if committed == before || shorter || is_invisible_text(committed) {
                return None;
            }
        }
        let committed = committed.to_owned();
        *shown = Some(committed.clone());
        committed
    } else {
        *shown = None;
        text
    };
    Some((reply_markdown(&text.into(), live, query.drawn(), query.image_rows), live))
}

struct Watcher {
    id: u32,
    part_id: SharedString,
    seen: Option<(String, bool, Option<PromptNames>)>,
    changed: Callback<bool>,
}

thread_local! {
    static WATCHERS: RefCell<(u32, Vec<Watcher>)> = const { RefCell::new((0, Vec::new())) };
}

fn record(part_id: &str) -> Option<(String, bool, Option<PromptNames>)> {
    let (text, live) = with_part(part_id, |part: &Part| (part.text.clone(), part.live))?;
    Some((text, live, prompt_names(part_id)))
}

/// Calls `changed` with whether the part still streams each time what it
/// shows may differ, also when it arrives later.
pub fn watch(part_id: SharedString, changed: Callback<bool>) -> Stop {
    let seen = record(&part_id);
    let id = WATCHERS.with_borrow_mut(|(last, watchers)| {
        *last += 1;
        watchers.push(Watcher { id: *last, part_id, seen, changed });
        *last
    });
    Stop::new(move || WATCHERS.with_borrow_mut(|(_, watchers)| watchers.retain(|watcher| watcher.id != id)))
}

/// Tells the watchers what the stores changed; call it with them released.
pub(super) fn tell_watchers() {
    WATCHERS.with_borrow_mut(|(_, watchers)| {
        for watcher in watchers {
            let same = with_part(&watcher.part_id, |part| {
                watcher.seen.as_ref().is_some_and(|(text, live, _)| *text == part.text && *live == part.live)
            })
            .unwrap_or(watcher.seen.is_none());
            if same && prompt_names(&watcher.part_id) == watcher.seen.as_ref().and_then(|(_, _, names)| names.clone()) {
                continue;
            }
            watcher.seen = record(&watcher.part_id);
            watcher.changed.post(watcher.seen.as_ref().is_some_and(|(_, live, _)| *live));
        }
    });
}
