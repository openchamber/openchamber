//! `highlights.wasm` (@pierre/highlights, the lexer React's chat and diffs
//! run) driven as its JavaScript glue drives it: `dist/highlighter.js` for a
//! whole text (`highlight`, output mode 3, UTF-16 line records, decoded as
//! `dist/tokens.js` `lineRecordsToTokens` does) and `dist/live.js` for a
//! document that grows (`liveStage`, `liveInitDoc`, `liveApplyEdits`,
//! `liveRun` and the line reads of `getLineTokens`).
//!
//! The module runs in wasmi natively (`native.rs`) and on the page's own
//! WebAssembly on the web (`web.rs`); both give the same memory and exports
//! to the code here.

use std::ops::Range;

#[cfg(not(target_arch = "wasm32"))]
use super::native::Wasm;
#[cfg(target_arch = "wasm32")]
use super::web::Wasm;

pub static WASM: &[u8] = include_bytes!("../../assets/highlights.wasm");

pub const PAGE: usize = 65536;
/// Where the input starts in a highlighter's memory (`inputPtr`).
const INPUT: usize = 81920;
/// Output mode 3: UTF-16 line records.
const MODE_RECORDS: u8 = 3;
/// The type of the record that ends a line.
const LINE_END: u32 = 0xffff_ffff;
/// `liveRun`'s budget for running to the end (`ex.liveRun(2147483647)`).
const RUN_ALL: i32 = i32::MAX;
/// A line's flags: its records are two words (end, type), not one.
const WIDE: i32 = 4;
/// A line's flags: the bytes of its terminator.
const TERMINATOR: i32 = 3;

/// What failed in the module (a trap, a missing export, a page that does
/// not let it run).
pub type Error = String;

/// Byte ranges of a text, in order, each with its token type (an index of
/// `tables::TOKEN_TYPES`).
pub type Spans = Vec<(Range<usize>, u8)>;

pub fn failed(error: impl std::fmt::Display) -> Error {
    format!("highlights.wasm: {error}")
}

/// The exports the glue calls.
#[derive(Debug, Clone, Copy)]
pub enum Export {
    Highlight,
    LiveStage,
    LiveInitDoc,
    LiveApplyEdits,
    LiveRun,
    LineCount,
    LineLen,
    LineByteLen,
    LineFlags,
    LineTokPtr,
    LineTokCount,
    ChangesPtr,
}

impl Export {
    pub fn name(self) -> &'static str {
        match self {
            Export::Highlight => "highlight",
            Export::LiveStage => "liveStage",
            Export::LiveInitDoc => "liveInitDoc",
            Export::LiveApplyEdits => "liveApplyEdits",
            Export::LiveRun => "liveRun",
            Export::LineCount => "liveLineCount",
            Export::LineLen => "liveLineLen",
            Export::LineByteLen => "liveLineByteLen",
            Export::LineFlags => "liveLineFlags",
            Export::LineTokPtr => "liveLineTokPtr",
            Export::LineTokCount => "liveLineTokCount",
            Export::ChangesPtr => "liveChangesPtr",
        }
    }
}

/// Refuses every memory growth, as a browser out of memory does (for the
/// tests).
#[cfg(test)]
pub static REFUSE_GROWTH: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// One instance of the module (`HighlightsHighlighter`).
pub struct Instance {
    wasm: Wasm,
}

impl Instance {
    pub fn new() -> Result<Self, Error> {
        Ok(Self { wasm: Wasm::new()? })
    }

    /// Pages of linear memory it holds.
    pub fn pages(&self) -> usize {
        self.wasm.size() / PAGE
    }

    fn u32_at(&self, at: usize) -> u32 {
        let mut word = [0; 4];
        self.wasm.read(at, &mut word);
        u32::from_le_bytes(word)
    }

    /// `count` little-endian words from `at`.
    fn words(&self, at: usize, count: usize) -> Vec<u32> {
        let mut bytes = vec![0; count * 4];
        self.wasm.read(at, &mut bytes);
        bytes.chunks_exact(4).map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect()
    }

    fn call(&mut self, export: Export, args: &[i32]) -> Result<i32, Error> {
        self.wasm.call(export, args)
    }

    /// `#growMemoryIfNeeded`: room for `len` bytes of input.
    fn grow_for(&mut self, len: usize) -> Result<(), Error> {
        let needed = (INPUT + len).div_ceil(PAGE);
        let pages = self.pages();
        if needed > pages {
            #[cfg(test)]
            if REFUSE_GROWTH.load(std::sync::atomic::Ordering::Relaxed) {
                return Err(failed("the memory was refused"));
            }
            self.wasm.grow(needed - pages)?;
        }
        Ok(())
    }

    /// `highlight()` of `code` in language `lang` with output mode 3
    /// (`codeToTokens`' lexing): its spans in bytes.
    pub fn highlight(&mut self, lang: u8, code: &str) -> Result<Spans, Error> {
        let len = code.len();
        self.grow_for(len + 96)?;
        self.wasm.write(INPUT, code.as_bytes());
        self.wasm.write(INPUT + len, &[0]);
        let mut header = [lang, MODE_RECORDS, 0, 0, 0, 0];
        header[2..6].copy_from_slice(&(len as u32).to_le_bytes());
        self.wasm.write(0, &header);
        self.call(Export::Highlight, &[])?;
        let start = self.u32_at(6) as usize;
        let bytes = self.u32_at(10) as usize;
        Ok(records_to_spans(code, &self.words(start, bytes / 4)))
    }

    /// `liveStage(len)` filled with `bytes`: where they are.
    fn stage(&mut self, bytes: &[u8]) -> Result<i32, Error> {
        let ptr = self.call(Export::LiveStage, &[bytes.len() as i32])?;
        self.wasm.write(ptr as u32 as usize, bytes);
        Ok(ptr)
    }
}

/// `lineRecordsToTokens`, in bytes: `[end, type]` pairs of UTF-16 offsets
/// of `code`; a `[next line start, LINE_END]` pair ends a line. Empty spans
/// are left out.
fn records_to_spans(code: &str, records: &[u32]) -> Spans {
    let mut spans = Spans::with_capacity(records.len() / 2);
    let mut chars = code.chars();
    let (mut unit, mut byte) = (0u32, 0usize);
    let mut to_byte = |target: u32| -> usize {
        while unit < target {
            let Some(c) = chars.next() else { break };
            unit += c.len_utf16() as u32;
            byte += c.len_utf8();
        }
        byte
    };
    let mut start = 0;
    for pair in records.chunks_exact(2) {
        let end = to_byte(pair[0]);
        if pair[1] == LINE_END {
            start = end;
            continue;
        }
        if end > start {
            spans.push((start..end, pair[1] as u8));
        }
        start = end;
    }
    spans
}

/// A document that grows (`LiveTokenizer`, its own instance): appending
/// lexes from the line the text was added to, with the state the lines
/// before it left, and gives the same tokens a whole highlight of the
/// longer text gives.
pub struct LiveDoc {
    instance: Instance,
    code: String,
    /// Each line's start in `code`, and where its spans start in `spans`.
    lines: Vec<(usize, usize)>,
    spans: Spans,
}

impl LiveDoc {
    /// `code` in language `lang`, lexed whole (`#createStaged` and a run).
    pub fn new(lang: u8, code: &str) -> Result<Self, Error> {
        let mut instance = Instance::new()?;
        let ptr = instance.stage(code.as_bytes())?;
        instance.call(Export::LiveInitDoc, &[ptr, code.len() as i32, lang as i32])?;
        let mut doc = Self { instance, code: code.to_owned(), lines: Vec::new(), spans: Spans::new() };
        doc.run_and_read(0)?;
        Ok(doc)
    }

    pub fn code(&self) -> &str {
        &self.code
    }

    pub fn spans(&self) -> &[(Range<usize>, u8)] {
        &self.spans
    }

    /// Adds `text` at the end (`applyEdits` of an insertion at the last
    /// line's end) and lexes on.
    pub fn append(&mut self, text: &str) -> Result<(), Error> {
        let last = self.instance.call(Export::LineCount, &[])? - 1;
        let column = self.instance.call(Export::LineLen, &[last])?;
        // `#stageEdits`: the count, one edit of six words (start line and
        // character, end line and character, text offset and length),
        // then the text.
        let header = 4 + 24;
        let mut block = Vec::with_capacity(header + text.len());
        for word in [1, last, column, last, column, header as i32, text.len() as i32] {
            block.extend_from_slice(&(word as u32).to_le_bytes());
        }
        block.extend_from_slice(text.as_bytes());
        let ptr = self.instance.stage(&block)?;
        self.instance.call(Export::LiveApplyEdits, &[ptr, 0])?;
        self.code.push_str(text);
        // `#readUpdate`: the lines that changed, from the first of them on.
        let changes = self.instance.call(Export::ChangesPtr, &[])? as u32 as usize;
        let changed = self.instance.u32_at(changes) as usize;
        let first = (0..changed)
            .map(|i| self.instance.u32_at(changes + 4 + i * 16 + 8) as usize)
            .min()
            .unwrap_or(last as usize);
        self.run_and_read(first.min(last as usize))
    }

    /// Runs the lexer to the end and reads lines `first..` again.
    fn run_and_read(&mut self, first: usize) -> Result<(), Error> {
        let instance = &mut self.instance;
        instance.call(Export::LiveRun, &[RUN_ALL, 0, 0])?;
        let count = instance.call(Export::LineCount, &[])? as usize;
        let first = first.min(self.lines.len());
        let (mut start, kept) = self.lines.get(first).copied().unwrap_or((0, 0));
        self.lines.truncate(first);
        self.spans.truncate(kept);
        for line in first..count {
            let index = line as i32;
            let byte_len = instance.call(Export::LineByteLen, &[index])? as usize;
            let flags = instance.call(Export::LineFlags, &[index])?;
            let records = instance.call(Export::LineTokCount, &[index])? as usize;
            let wide = flags & WIDE != 0;
            let words = match records {
                0 => Vec::new(),
                _ => {
                    let ptr = instance.call(Export::LineTokPtr, &[index])? as u32 as usize;
                    instance.words(ptr, if wide { records * 2 } else { records })
                }
            };
            self.lines.push((start, self.spans.len()));
            let text = self.code.get(start..start + byte_len).unwrap_or("");
            let mut chars = text.chars();
            let (mut unit, mut byte, mut from) = (0u32, 0usize, 0usize);
            for r in 0..records {
                let (end, kind) = if wide { (words[r * 2], words[r * 2 + 1]) } else { (words[r] & 0x00ff_ffff, words[r] >> 24) };
                while unit < end {
                    let Some(c) = chars.next() else { break };
                    unit += c.len_utf16() as u32;
                    byte += c.len_utf8();
                }
                if byte > from {
                    self.spans.push((start + from..start + byte, kind as u8));
                    from = byte;
                }
            }
            // A line without records is one plain token (`getLineTokens`).
            if records == 0 && !text.is_empty() {
                self.spans.push((start..start + text.len(), 0));
            }
            start += byte_len + (flags & TERMINATOR) as usize;
        }
        Ok(())
    }
}
