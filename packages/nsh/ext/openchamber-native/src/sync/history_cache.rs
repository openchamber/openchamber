//! Session history that can be painted before the next tail read. Active
//! slots own their mutable transcripts; asynchronous reads never write here.

use std::collections::{HashMap, HashSet, VecDeque};
use std::time::Duration;

use nsh_core::prelude::*;
use nsh_core::time::Instant;

use super::{Chat, HistoryPaging, KitTranscript, Message, Place, Side, Store, model, with_store};
use super::history_tail::Coverage;

const IDLE_TTL: Duration = Duration::from_secs(5 * 60);
/// The open sessions left last stay however long they wait: the web keeps their rows
/// (`KEPT_ROWS` in `row-snapshot.ts`, less the open one) and shows them again on a return.
const KEPT: usize = if cfg!(target_arch = "wasm32") { 3 } else { 0 };
// Match React's desktop and constrained cache budgets per directory.
const LIMIT: usize = if cfg!(any(target_os = "ios", target_os = "android")) { 6 } else { 20 };


const CACHED_USER_TURNS: usize = 10;
const CACHED_MAX_RECORDS: usize = 300;
const CACHED_MAX_BYTES: usize = 1_500_000;

/// What a session's saved rows should become: untouched while `settled` is
/// false, `bytes` otherwise, and forgotten when those are absent.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct CacheableHistory {
    pub settled: bool,
    pub bytes: Option<Vec<u8>>,
}

/// The last turns of a transcript at rest, as React's `buildCachedTranscript` keeps them.
pub(super) fn cacheable(transcript: &KitTranscript) -> CacheableHistory {
    let messages = &transcript.messages;
    let answered = messages.iter().rev()
        .find(|message| matches!(message, Message::User { .. } | Message::Assistant(_)))
        .is_some_and(|message| matches!(message, Message::Assistant(_)));
    if transcript.busy() || (!messages.is_empty() && !answered) {
        return CacheableHistory::default();
    }
    let bytes = [CACHED_USER_TURNS, 5, 3, 2, 1].into_iter().find_map(|turns| {
        let records = if turns == CACHED_USER_TURNS { super::TAIL_PAGE_SIZE } else { 0 };
        let bytes = model::preview::encode(&messages[cached_start(messages, turns, records)?..]);
        (bytes.len() <= CACHED_MAX_BYTES).then_some(bytes)
    });
    CacheableHistory { settled: true, bytes }
}

/// Where the newest `turns` prompts and `records` messages begin, with the notices before that prompt.
fn cached_start(messages: &[Message], turns: usize, records: usize) -> Option<usize> {
    let floor = messages.len().saturating_sub(CACHED_MAX_RECORDS);
    let enough = messages.len().saturating_sub(records).max(floor);
    let mut start = None;
    let prompts = (floor..messages.len()).rev().filter(|&at| matches!(messages[at], Message::User { .. }));
    for (count, at) in prompts.enumerate() {
        start = Some(at);
        if count + 1 >= turns && at <= enough { break; }
    }
    let mut start = start?;
    while start > 0 && matches!(messages[start - 1], Message::Notice(_)) { start -= 1; }
    Some(start)
}

#[derive(Default)]
pub(super) struct HistoryCache {
    // Oldest use first. Entries with either slot visible don't age out.
    entries: VecDeque<Entry>,
    timer_running: bool,
}

struct Entry {
    id: String,
    idle_since: Option<Instant>,
    main: Option<MainHistory>,
    side: Option<Side>,
}

struct MainHistory {
    transcript: KitTranscript,
    revert: Option<String>,
    revert_cut: Option<String>,
    discarded_messages: HashSet<String>,
    revert_reload: Option<HashSet<String>>,
    older_cursor: Option<String>,
    coverage: Coverage,
    gapped: Option<HashSet<String>>,
}

impl Entry {
    fn transcripts(&self) -> impl Iterator<Item = &KitTranscript> {
        self.main.iter().map(|main| &main.transcript).chain(self.side.iter().map(|side| &side.transcript))
    }
}

impl HistoryCache {
    fn touch(&mut self, id: &str) -> &mut Entry {
        let entry = self.remove(id).unwrap_or_else(|| Entry {
            id: id.to_owned(), idle_since: None, main: None, side: None,
        });
        self.entries.push_back(entry);
        self.entries.back_mut().unwrap()
    }

    fn remove(&mut self, id: &str) -> Option<Entry> {
        let index = self.entries.iter().position(|entry| entry.id == id)?;
        self.entries.remove(index)
    }

    fn prune(
        &mut self,
        now: Instant,
        shown: &HashSet<&str>,
        directories: &HashMap<String, String>,
        limit: usize,
    ) -> HashSet<String> {
        let visible = |id: &str| shown.contains(id);
        let mut dropped = HashSet::new();
        let kept: HashSet<String> = self.entries.iter().rev()
            .filter(|entry| entry.main.is_some() && !visible(&entry.id))
            .take(KEPT).map(|entry| entry.id.clone()).collect();
        self.entries.retain_mut(|entry| {
            if entry.main.is_none() && entry.side.is_none() {
                return false;
            }
            if visible(&entry.id) || kept.contains(&entry.id) {
                entry.idle_since = None;
                return true;
            }
            let expired = now.saturating_duration_since(*entry.idle_since.get_or_insert(now)) >= IDLE_TTL;
            if expired {
                dropped.extend(entry.transcripts().flat_map(|t| user_ids(&t.messages)).map(str::to_owned));
            }
            !expired
        });
        // Unknown sessions share a bucket until their directory is learned.
        // The sidebar selection can change without changing either slot's directory.
        let directory = |id: &str| directories.get(id).map(String::as_str).filter(|path| !path.is_empty());
        let mut occupied = HashMap::<Option<&str>, usize>::new();
        let parked = self.entries.iter().map(|entry| entry.id.as_str()).filter(|id| !visible(id));
        for id in shown.iter().copied().chain(parked) {
            *occupied.entry(directory(id)).or_default() += 1;
        }
        self.entries.retain(|entry| {
            if visible(&entry.id) {
                return true;
            }
            let count = occupied.get_mut(&directory(&entry.id)).unwrap();
            if *count <= limit {
                return true;
            }
            *count -= 1;
            dropped.extend(entry.transcripts().flat_map(|t| user_ids(&t.messages)).map(str::to_owned));
            false
        });
        dropped
    }

    fn next_expiry(&self, now: Instant) -> Option<Duration> {
        let since = self.entries.iter().filter_map(|entry| entry.idle_since).min()?;
        Some(IDLE_TTL.saturating_sub(now.saturating_duration_since(since)))
    }
}

impl Side {
    /// What a later visit finds: a read still out leaves a gap.
    fn as_parked(mut self, requested: u64) -> Self {
        if requested > self.tail_applied {
            self.coverage.mark_gap(&self.transcript, &mut self.gapped);
        }
        self
    }
}

impl Store {
    /// The open session as it stands, or one just left, as it was parked.
    pub(super) fn cacheable_history(&self, session: &str) -> CacheableHistory {
        let held = match &self.chat.transcript {
            Some(open) if open.session == session => {
                let settled = self.chat.history_ready && self.chat.revert_checked && self.chat.revert.is_none() && self.chat.revert_reload.is_none();
                settled.then_some(open)
            }
            _ => self.history_cache.entries.iter().find(|entry| entry.id == session)
                .and_then(|entry| entry.main.as_ref())
                .filter(|main| main.revert.is_none() && main.revert_reload.is_none())
                .map(|main| &main.transcript),
        };
        held.map(cacheable).unwrap_or_default()
    }

    pub(super) fn select_main_history(&mut self, id: String) -> bool {
        if self.chat.transcript.as_ref().is_some_and(|t| t.session == id) {
            return self.chat.history_ready;
        }
        self.prune_history_cache(Instant::now());
        self.park_main_history();
        let cached = self.history_cache.remove(&id).and_then(|mut entry| {
            let main = entry.main.take();
            if entry.side.is_some() {
                self.history_cache.entries.push_back(entry);
            }
            main
        }).or_else(|| self.shown_elsewhere(&id));
        self.chat.history_revision += 1;
        self.chat.revert_revision += 1;
        self.chat.history_ready = cached.is_some();
        self.chat.revert_checked = cached.is_some();
        let history = cached.unwrap_or_else(|| MainHistory {
            transcript: KitTranscript { session: id, ..KitTranscript::default() },
            revert: None,
            revert_cut: None,
            discarded_messages: HashSet::new(),
            revert_reload: None,
            older_cursor: None,
            coverage: Coverage::Fresh,
            gapped: None,
        });
        self.chat.transcript = Some(history.transcript);
        self.chat.revert = history.revert;
        self.chat.revert_cut = history.revert_cut;
        self.chat.discarded_messages = history.discarded_messages;
        self.chat.revert_reload = history.revert_reload;
        self.chat.paging = HistoryPaging { older_cursor: history.older_cursor, coverage: history.coverage, ..HistoryPaging::default() };
        self.chat.gapped = history.gapped;
        self.prune_history_cache(Instant::now());
        self.chat.history_ready
    }

    /// Keeps the open session's history for the next visit, and leaves none open.
    pub(super) fn park_main_history(&mut self) {
        if let Some(transcript) = self.chat.transcript.take()
            && self.chat.history_ready && self.chat.revert_checked
        {
            let id = transcript.session.clone();
            if self.chat.paging.tail_requested > self.chat.paging.tail_applied || self.chat.paging.revert_pending {
                self.chat.paging.coverage.mark_gap(&transcript, &mut self.chat.gapped);
            }
            self.history_cache.touch(&id).main = Some(MainHistory {
                transcript,
                revert: self.chat.revert.take(),
                revert_cut: self.chat.revert_cut.take(),
                discarded_messages: std::mem::take(&mut self.chat.discarded_messages),
                revert_reload: self.chat.revert_reload.take(),
                older_cursor: self.chat.paging.older_cursor.take(),
                coverage: std::mem::take(&mut self.chat.paging.coverage),
                gapped: self.chat.gapped.take(),
            });
        }
    }

    /// The history of a session another window shows, as this one would find it parked.
    fn shown_elsewhere(&self, id: &str) -> Option<MainHistory> {
        let chat = self.others.values().find(|chat| {
            chat.history_ready && chat.revert_checked && chat.transcript.as_ref().is_some_and(|t| t.session == id)
        })?;
        let mut history = MainHistory {
            transcript: chat.transcript.clone()?,
            revert: chat.revert.clone(),
            revert_cut: chat.revert_cut.clone(),
            discarded_messages: chat.discarded_messages.clone(),
            revert_reload: chat.revert_reload.clone(),
            older_cursor: chat.paging.older_cursor.clone(),
            coverage: chat.paging.coverage.clone(),
            gapped: chat.gapped.clone(),
        };
        if chat.paging.tail_requested > chat.paging.tail_applied || chat.paging.revert_pending {
            history.coverage.mark_gap(&history.transcript, &mut history.gapped);
        }
        Some(history)
    }

    pub(super) fn select_side_history(&mut self, place: Place, id: Option<String>) {
        if self.chat.side(place).map(|side| side.transcript.session.as_str()) == id.as_deref() {
            return;
        }
        self.prune_history_cache(Instant::now());
        let visit = &mut self.chat.sides[place as usize];
        if let Some(side) = visit.side.take().filter(|side| side.history_ready) {
            let previous = side.transcript.session.clone();
            self.history_cache.touch(&previous).side = Some(side.as_parked(visit.requested));
        }
        visit.revision += 1;
        visit.requested = 0;
        let next = id.map(|id| {
            self.side_elsewhere(&id).or_else(|| self.history_cache.remove(&id).and_then(|mut entry| {
                let side = entry.side.take();
                if entry.main.is_some() {
                    self.history_cache.entries.push_back(entry);
                }
                side
            })).map(|mut side| {
                side.tail_applied = 0;
                side.loading_older = false;
                side.streamed.restart();
                side
            }).unwrap_or_else(|| Side {
                transcript: KitTranscript { session: id, ..KitTranscript::default() },
                ..Side::default()
            })
        });
        self.chat.sides[place as usize].side = next;
        self.prune_history_cache(Instant::now());
    }

    /// [`Self::shown_elsewhere`] for a side session: the other place of this window can show it too.
    fn side_elsewhere(&self, id: &str) -> Option<Side> {
        let visits = || std::iter::once(&self.chat).chain(self.others.values()).flat_map(|chat| &chat.sides);
        visits().find_map(|visit| {
            let side = visit.side.as_ref().filter(|side| side.history_ready && side.transcript.session == id)?;
            Some(side.clone().as_parked(visit.requested))
        })
    }

    pub(super) fn prune_history_cache(&mut self, now: Instant) {
        let shown = self.chat.transcripts().chain(self.others.values().flat_map(Chat::transcripts)).map(|t| t.session.as_str()).collect();
        let dropped = self.history_cache.prune(now, &shown, &self.directories, LIMIT);
        self.release_user_extras(dropped);
    }

    /// Keeps a history read before its session was opened. Every chat that was really open outranks it:
    /// it goes first in the list, where histories are dropped from.
    pub(super) fn park_ahead(&mut self, id: String, transcript: KitTranscript, older_cursor: Option<String>, stale: bool) {
        if self.history_cache.entries.iter().any(|entry| entry.id == id && entry.main.is_some()) {
            return;
        }
        let mut main = MainHistory {
            transcript, older_cursor,
            revert: None, revert_cut: None, discarded_messages: HashSet::new(), revert_reload: None,
            coverage: Coverage::Fresh, gapped: None,
        };
        if stale {
            main.coverage.mark_gap(&main.transcript, &mut main.gapped);
        }
        if let Some(entry) = self.history_cache.entries.iter_mut().find(|entry| entry.id == id) {
            entry.main = Some(main);
        } else {
            self.history_cache.entries.push_front(Entry { id, idle_since: None, main: Some(main), side: None });
        }
        self.prune_history_cache(Instant::now());
    }

    /// Whether one more history of this session's folder fits without dropping another.
    pub(super) fn has_room_ahead(&self, id: &str) -> bool {
        let directory = |id: &str| self.directories.get(id).filter(|path| !path.is_empty());
        let wanted = directory(id);
        let held: HashSet<&str> = self.shown().map(|open| open.session.as_str())
            .chain(self.history_cache.entries.iter().map(|entry| entry.id.as_str()))
            .chain(self.reading_ahead.keys().map(String::as_str))
            .filter(|held| *held != id && directory(held) == wanted).collect();
        held.len() < LIMIT
    }

    pub(super) fn holds_history(&self, id: &str) -> bool {
        self.chat.transcript.as_ref().is_some_and(|open| open.session == id)
            || self.history_cache.entries.iter().any(|entry| entry.id == id && entry.main.is_some())
    }

    pub(super) fn mark_parked_gap(&mut self, session: Option<&str>) {
        for (id, stale) in &mut self.reading_ahead {
            *stale |= session.is_none_or(|session| session == id);
        }
        for entry in &mut self.history_cache.entries {
            if session.is_some_and(|id| id != entry.id) {
                continue;
            }
            if let Some(main) = &mut entry.main && !main.coverage.is_stale() {
                main.coverage.mark_gap(&main.transcript, &mut main.gapped);
            }
            if let Some(side) = &mut entry.side && !side.coverage.is_stale() {
                side.coverage.mark_gap(&side.transcript, &mut side.gapped);
            }
            if session.is_some() {
                break;
            }
        }
    }

    pub(super) fn invalidate_parked_history(&mut self, id: &str) {
        self.reading_ahead.remove(id);
        if let Some(entry) = self.history_cache.remove(id) {
            self.release_user_extras(entry.transcripts().flat_map(|t| user_ids(&t.messages)).map(str::to_owned).collect());
        }
    }

    pub(super) fn release_detached_page(&self, session: &str, page: Option<&model::WireMessagePage>) {
        self.release_detached_messages(session, page.map(|page| page.messages.as_slice()));
    }

    pub(super) fn release_detached_messages(&self, session: &str, messages: Option<&[Message]>) {
        if self.shown().any(|t| t.session == session) {
            return;
        }
        if let Some(messages) = messages {
            self.release_user_extras(user_ids(messages).map(str::to_owned).collect());
        }
    }

    /// The messages this server's histories have in memory.
    pub(super) fn message_ids(&self) -> HashSet<String> {
        self.shown().chain(self.history_cache.entries.iter().flat_map(Entry::transcripts))
            .flat_map(|transcript| transcript.messages.iter().map(|message| message.id().to_owned())).collect()
    }

    pub(super) fn release_user_extras(&self, mut dropped: HashSet<String>) {
        if dropped.is_empty() {
            return;
        }
        let retained = self.shown()
            .chain(self.history_cache.entries.iter().flat_map(Entry::transcripts));
        for id in retained.flat_map(|t| user_ids(&t.messages)) {
            dropped.remove(id);
        }
        if !dropped.is_empty() {
            // Only sweep known discarded messages. Kit extracts extras on the
            // I/O thread, so unrelated pages may still be on their way here.
            model::retain_user_messages(&|id| !dropped.contains(id));
        }
    }
}

fn user_ids(messages: &[Message]) -> impl Iterator<Item = &str> {
    messages.iter().filter_map(|message| match message {
        Message::User { id, .. } => Some(id.as_str()),
        _ => None,
    })
}

/// One timer for the next idle expiration. Navigation also prunes before
/// restoring, so a throttled browser timer cannot revive an expired entry.
pub(super) fn schedule_expiry() {
    let delay = with_store(|store| {
        let cache = &mut store.history_cache;
        if cache.timer_running {
            return None;
        }
        let delay = cache.next_expiry(Instant::now())?;
        cache.timer_running = true;
        Some(delay)
    }).flatten();
    let Some(mut delay) = delay else { return };
    super::connection::spawn_shared(async move {
        loop {
            timer(delay).await;
            let next = with_store(|store| {
                let now = Instant::now();
                store.prune_history_cache(now);
                let next = store.history_cache.next_expiry(now);
                store.history_cache.timer_running = next.is_some();
                next
            }).flatten();
            let Some(next) = next else { break };
            delay = next;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(cache: &mut HistoryCache, id: &str) {
        cache.touch(id).side = Some(Side {
            transcript: KitTranscript {
                session: id.into(),
                messages: vec![Message::User { id: id.into(), text: String::new() }],
                ..KitTranscript::default()
            },
            history_ready: true,
            ..Side::default()
        });
    }

    #[test]
    fn a_saved_tail_starts_at_a_prompt_and_waits_for_the_answer() {
        let user = |at: usize| Message::User { id: format!("msg_cached_{at}"), text: "Prompt".into() };
        let answer = |at: usize, done: bool| model::parse_message(&serde_json::json!({
            "id": format!("msg_cached_{at}"), "type": "assistant", "content": [{ "type": "text", "text": "Answer" }],
            "time": if done { serde_json::json!({ "created": 1, "completed": 2 }) } else { serde_json::json!({ "created": 1 }) },
        })).unwrap();
        let mut transcript = KitTranscript {
            messages: (0..400).map(|at| if at % 2 == 0 { user(at) } else { answer(at, true) }).collect(),
            ..KitTranscript::default()
        };
        let saved = cacheable(&transcript);
        let shown = model::preview::decode(&saved.bytes.unwrap()).unwrap();
        assert!(saved.settled);
        assert_eq!((shown.len(), shown[0].id()), (100, "msg_cached_300"));
        transcript.messages.push(user(400));
        assert_eq!(cacheable(&transcript), CacheableHistory::default());
        transcript.messages.push(answer(401, false));
        assert_eq!(cacheable(&transcript), CacheableHistory::default());
        transcript.messages.clear();
        assert_eq!(cacheable(&transcript), CacheableHistory { settled: true, bytes: None });
    }

    #[test]
    fn overflow_uses_each_slots_directory_and_a_shared_unknown_bucket() {
        let mut cache = HistoryCache::default();
        for id in ["a_old", "b_old", "unknown_old", "a_new", "b_new", "unknown_new"] {
            put(&mut cache, id);
        }
        let mut directories = HashMap::from([
            ("a_open".into(), "/a".into()),
            ("a_old".into(), "/a".into()),
            ("a_new".into(), "/a".into()),
            ("b_side".into(), "/b".into()),
            ("b_old".into(), "/b".into()),
            ("b_new".into(), "/b".into()),
        ]);
        let now = Instant::now();
        let dropped = cache.prune(now, &HashSet::from(["a_open", "b_side"]), &directories, 2);
        assert_eq!(dropped, HashSet::from(["a_old".into(), "b_old".into()]));
        assert_eq!(cache.entries.len(), 4);

        directories.insert("unknown_new".into(), "/c".into());
        put(&mut cache, "unknown_latest");
        assert!(cache.prune(now, &HashSet::from(["a_open", "b_side"]), &directories, 2).is_empty());
        put(&mut cache, "unknown_extra");
        let dropped = cache.prune(now, &HashSet::from(["a_open", "b_side"]), &directories, 2);
        assert_eq!(dropped, HashSet::from(["unknown_old".into()]));
    }

    #[test]
    fn the_same_session_counts_once_and_ages_only_after_both_slots_leave() {
        let mut cache = HistoryCache::default();
        put(&mut cache, "a");
        put(&mut cache, "b");
        let directories = HashMap::new();
        let start = Instant::now();
        assert!(cache.prune(start, &HashSet::from(["a"]), &directories, 2).is_empty());
        assert_eq!(cache.next_expiry(start), Some(IDLE_TTL));
        let later = start + IDLE_TTL;
        assert_eq!(cache.prune(later, &HashSet::from(["a"]), &directories, 2), HashSet::from(["b".into()]));
        assert_eq!(cache.next_expiry(later), None);
        cache.prune(later, &HashSet::new(), &directories, 2);
        assert_eq!(cache.next_expiry(later), Some(IDLE_TTL));
        assert_eq!(cache.prune(later + IDLE_TTL, &HashSet::new(), &directories, 2), HashSet::from(["a".into()]));
    }
}
