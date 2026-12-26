//! The highlighter the process shares: one instance for whole texts, one
//! per block that grows, and the last results, so a block shown again (a
//! row scrolled back, a re-render) is not lexed again and gets the same
//! `Arc` (which nsh-base's streamed code parts compare by pointer).
//!
//! Called on the engine thread (code blocks, tool output) and on blocking
//! threads (diff and editor highlighting jobs), so it sits behind a mutex.

use std::{collections::VecDeque, sync::Mutex};

use super::{
    Runs, Tokens,
    engine::{Instance, LiveDoc, Spans},
};

/// Results kept, at most: more than a long reply's blocks.
const RECENT: usize = 64;
/// And their bytes (code and tokens), at most.
const RECENT_BYTES: usize = 16 * 1024 * 1024;
/// Blocks lexed on as they grow, at most (`MarkdownCodeHighlighter` keeps
/// four previous results); the oldest is dropped first.
const STREAMS: usize = 4;
/// A whole-text instance grown past this many pages is replaced for a small
/// text (`assertShared`).
const SHARED_PAGES: usize = 128;
const PAGE: usize = 65536;

struct Entry {
    lang: u8,
    runs: Runs,
    code: String,
    tokens: Tokens,
    /// Lexed on as the block grew: the live lexer reads no further than a
    /// line, so a name at a line's end followed by `(` on the next is not
    /// the function the whole text's lexing (React's) makes it. Handed out
    /// only to a block that is streaming.
    live: bool,
}

impl Entry {
    fn bytes(&self) -> usize {
        self.code.len() + self.tokens.len() * std::mem::size_of::<(std::ops::Range<usize>, u8)>()
    }
}

struct Stream {
    lang: u8,
    doc: LiveDoc,
}

#[derive(Default)]
struct Service {
    shared: Option<Instance>,
    recent: VecDeque<Entry>,
    recent_bytes: usize,
    streams: Vec<Stream>,
}

#[cfg(not(test))]
static SERVICE: Mutex<Option<Service>> = Mutex::new(None);

// Each test's thread has a highlighter of its own: tests of the transcript and
// of pages release streams too, which ended those another test was counting.
#[cfg(test)]
thread_local! {
    static SERVICE: Mutex<Option<Service>> = const { Mutex::new(None) };
}

/// The process's highlighter, made on first use.
#[cfg(not(test))]
fn with_service<R>(f: impl FnOnce(&mut Service) -> R) -> R {
    with_slot(&SERVICE, f)
}

/// The highlighter of the test's thread, made on first use.
#[cfg(test)]
fn with_service<R>(f: impl FnOnce(&mut Service) -> R) -> R {
    SERVICE.with(|service| with_slot(service, f))
}

fn with_slot<R>(service: &Mutex<Option<Service>>, f: impl FnOnce(&mut Service) -> R) -> R {
    let mut slot = service.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    f(slot.get_or_insert_with(Service::default))
}

fn plain(code: &str) -> Tokens {
    let mut spans: Vec<(std::ops::Range<usize>, u8)> = Vec::new();
    let mut at = 0;
    for line in code.split('\n') {
        if !line.is_empty() {
            spans.push((at..at + line.len(), 0));
        }
        at += line.len() + 1;
    }
    spans.into()
}

/// The tokens of `code` in the language with Wasm id `lang`, in `runs`.
/// `streaming`: the code is a chat block whose view is streaming, so it may
/// be one that grew since it was last highlighted and be lexed on; anything
/// else is lexed whole and never gets a live result. A failure of the module
/// leaves the code plain and is logged.
pub fn tokens(lang: u8, code: &str, runs: Runs, streaming: bool) -> Tokens {
    match with_service(|service| service.tokens(lang, code, runs, streaming)) {
        Ok(tokens) => tokens,
        Err(error) => {
            eprintln!("highlighter: {error}");
            plain(code)
        }
    }
}

/// Whether the module runs here: natively it does; a page may refuse it
/// (`web.rs`). Tried once.
pub fn available() -> bool {
    static AVAILABLE: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *AVAILABLE.get_or_init(|| match Instance::new() {
        Ok(_) => true,
        Err(error) => {
            eprintln!("highlighter: {error}");
            false
        }
    })
}

/// Frees the instances of growing blocks and forgets what they lexed: a
/// part stopped streaming or went away. A block still streaming elsewhere
/// is lexed whole once and lexed on again from there.
pub fn release_streams() {
    with_service(|service| {
        service.streams.clear();
        service.recent.retain(|e| !e.live);
        service.recent_bytes = service.recent.iter().map(Entry::bytes).sum();
    });
}

/// Forgets every result (for the tests).
#[cfg(test)]
pub fn forget() {
    with_service(|service| {
        service.recent.clear();
        service.recent_bytes = 0;
    });
}

/// The records of the block lexed on last (for the tests).
#[cfg(test)]
pub fn stream_records() -> Option<Vec<(std::ops::Range<usize>, u8)>> {
    with_service(|service| service.streams.last().map(|s| s.doc.spans().to_vec()))
}

/// How many blocks are lexed on as they grow (for the tests).
#[cfg(test)]
pub fn streams() -> usize {
    with_service(|service| service.streams.len())
}

impl Service {
    fn tokens(&mut self, lang: u8, code: &str, runs: Runs, streaming: bool) -> Result<Tokens, String> {
        let known = self
            .recent
            .iter()
            .rposition(|e| e.lang == lang && e.runs == runs && e.code == code && (streaming || !e.live));
        if let Some(at) = known {
            let entry = self.recent.remove(at).expect("found");
            let tokens = entry.tokens.clone();
            self.recent.push_back(entry);
            return Ok(tokens);
        }
        // Lexing on is for a chat block in a streaming view only; anything
        // else, a finished block included, is lexed whole.
        let grown = match streaming && runs == Runs::Chat {
            true => self.grown(lang, code),
            false => None,
        };
        let (records, live) = match grown {
            Some(records) => (records?, true),
            None => (self.whole(lang, code)?, false),
        };
        let tokens: Tokens = runs.apply(code, &records).into();
        self.keep(Entry { lang, runs, code: code.to_owned(), tokens: tokens.clone(), live });
        Ok(tokens)
    }

    /// The tokens of a block that grew by appending: on from its stream,
    /// or from a new one when a result of its start is known (the block
    /// is growing). `None` for code that is not a known text grown.
    fn grown(&mut self, lang: u8, code: &str) -> Option<Result<Spans, String>> {
        let grows = |known: &str| !known.is_empty() && code.len() > known.len() && code.starts_with(known);
        if let Some(at) = self.streams.iter().position(|s| s.lang == lang && grows(s.doc.code())) {
            let mut stream = self.streams.remove(at);
            let added = &code[stream.doc.code().len()..];
            return Some(match stream.doc.append(added) {
                Ok(()) => {
                    let records = stream.doc.spans().to_vec();
                    self.streams.push(stream);
                    Ok(records)
                }
                Err(error) => Err(error),
            });
        }
        if !self.recent.iter().any(|e| e.lang == lang && grows(&e.code)) {
            return None;
        }
        Some(LiveDoc::new(lang, code).map(|doc| {
            let records = doc.spans().to_vec();
            if self.streams.len() >= STREAMS {
                self.streams.remove(0);
            }
            self.streams.push(Stream { lang, doc });
            records
        }))
    }

    /// The tokens of a whole text, on the shared instance.
    fn whole(&mut self, lang: u8, code: &str) -> Result<Spans, String> {
        if self.shared.as_ref().is_some_and(|s| s.pages() > SHARED_PAGES && code.len() <= PAGE) {
            self.shared = None;
        }
        if self.shared.is_none() {
            self.shared = Some(Instance::new()?);
        }
        let Some(shared) = self.shared.as_mut() else { return Err("no instance".to_owned()) };
        match shared.highlight(lang, code) {
            Ok(spans) => Ok(spans),
            Err(error) => {
                // A trapped instance is not trusted again.
                self.shared = None;
                Err(error)
            }
        }
    }

    /// Keeps a result, in place of those of the texts it grew from.
    fn keep(&mut self, entry: Entry) {
        let before = self.recent.len();
        self.recent
            .retain(|e| !(e.lang == entry.lang && e.runs == entry.runs && entry.code.starts_with(e.code.as_str())));
        if self.recent.len() != before {
            self.recent_bytes = self.recent.iter().map(Entry::bytes).sum();
        }
        self.recent_bytes += entry.bytes();
        self.recent.push_back(entry);
        while self.recent.len() > RECENT || (self.recent_bytes > RECENT_BYTES && self.recent.len() > 1) {
            if let Some(old) = self.recent.pop_front() {
                self.recent_bytes -= old.bytes();
            }
        }
    }
}

