//! `highlights.wasm` interpreted by wasmi, where the app runs natively.

use std::sync::OnceLock;

use wasmi::{Caller, Engine, Linker, Memory, Module, Store, TypedFunc};

use super::engine::{Error, Export, WASM, failed};

/// The compiled module, shared by every instance (`init`'s `wasmModule`).
struct Compiled {
    engine: Engine,
    module: Module,
}

fn compiled() -> Result<&'static Compiled, Error> {
    static COMPILED: OnceLock<Result<Compiled, Error>> = OnceLock::new();
    COMPILED
        .get_or_init(|| {
            let engine = Engine::default();
            let module = Module::new(&engine, WASM).map_err(failed)?;
            Ok(Compiled { engine, module })
        })
        .as_ref()
        .map_err(Clone::clone)
}

/// `#idClass`: whether the code point whose `len` UTF-8 bytes start at `ptr`
/// is `ID_Start` (or `ID_Continue`, with U+200C and U+200D), as the glue's
/// Unicode regexes test it.
fn id_class(caller: &Caller<'_, Option<Memory>>, ptr: i32, len: i32, continues: bool) -> i32 {
    let Some(memory) = *caller.data() else { return 0 };
    let bytes = memory.data(caller);
    let at = ptr as u32 as usize;
    let byte = |i: usize| bytes.get(at + i).copied().unwrap_or(0) as u32;
    let code = match len {
        2 => (byte(0) & 31) << 6 | byte(1) & 63,
        3 => (byte(0) & 15) << 12 | (byte(1) & 63) << 6 | byte(2) & 63,
        _ => (byte(0) & 7) << 18 | (byte(1) & 63) << 12 | (byte(2) & 63) << 6 | byte(3) & 63,
    };
    let Some(c) = char::from_u32(code) else { return 0 };
    let yes = if continues {
        c == '\u{200C}' || c == '\u{200D}' || unicode_id::UnicodeID::is_id_continue(c)
    } else {
        unicode_id::UnicodeID::is_id_start(c)
    };
    yes as i32
}

/// The exports the glue calls, by their arity.
struct Exports {
    highlight: TypedFunc<(), ()>,
    live_stage: TypedFunc<i32, i32>,
    live_init_doc: TypedFunc<(i32, i32, i32), ()>,
    live_apply_edits: TypedFunc<(i32, i32), ()>,
    live_run: TypedFunc<(i32, i32, i32), i32>,
    live_line_count: TypedFunc<(), i32>,
    live_line_len: TypedFunc<i32, i32>,
    live_line_byte_len: TypedFunc<i32, i32>,
    live_line_flags: TypedFunc<i32, i32>,
    live_line_tok_ptr: TypedFunc<i32, i32>,
    live_line_tok_count: TypedFunc<i32, i32>,
    live_changes_ptr: TypedFunc<(), i32>,
}

/// One instance and its memory.
pub struct Wasm {
    store: Store<Option<Memory>>,
    memory: Memory,
    input: usize,
    exports: Exports,
}

impl Wasm {
    pub fn new() -> Result<Self, Error> {
        let compiled = compiled()?;
        let mut store = Store::new(&compiled.engine, None);
        let mut linker = Linker::<Option<Memory>>::new(&compiled.engine);
        linker
            .func_wrap("env", "is_id_start", |c: Caller<'_, Option<Memory>>, ptr: i32, len: i32| {
                id_class(&c, ptr, len, false)
            })
            .map_err(failed)?;
        linker
            .func_wrap("env", "is_id_continue", |c: Caller<'_, Option<Memory>>, ptr: i32, len: i32| {
                id_class(&c, ptr, len, true)
            })
            .map_err(failed)?;
        // Lexers registered beside the built-in ones; there are none, as the
        // glue answers without `registerLanguages`.
        linker
            .func_wrap("env", "lex_line", |_: i32, _: i32, _: i32, _: i32, _: i32| -> i32 { 0 })
            .map_err(failed)?;
        linker.func_wrap("env", "fence_language", |_: i32, _: i32| -> i32 { 0 }).map_err(failed)?;
        linker
            .func_wrap("env", "fence_lex", |_: i32, _: i32, _: i32, _: i32, _: i32, _: i32| -> i32 { 0 })
            .map_err(failed)?;
        let wasm = linker.instantiate_and_start(&mut store, &compiled.module).map_err(failed)?;
        let memory = wasm.get_memory(&store, "memory").ok_or_else(|| failed("no memory export"))?;
        *store.data_mut() = Some(memory);
        let input = wasm
            .get_global(&store, "inputPtr")
            .and_then(|global| global.get(&store).i32())
            .ok_or_else(|| failed("no inputPtr export"))? as u32 as usize;
        macro_rules! export {
            ($export:expr) => {
                wasm.get_typed_func(&store, Export::name($export)).map_err(failed)?
            };
        }
        let exports = Exports {
            highlight: export!(Export::Highlight),
            live_stage: export!(Export::LiveStage),
            live_init_doc: export!(Export::LiveInitDoc),
            live_apply_edits: export!(Export::LiveApplyEdits),
            live_run: export!(Export::LiveRun),
            live_line_count: export!(Export::LineCount),
            live_line_len: export!(Export::LineLen),
            live_line_byte_len: export!(Export::LineByteLen),
            live_line_flags: export!(Export::LineFlags),
            live_line_tok_ptr: export!(Export::LineTokPtr),
            live_line_tok_count: export!(Export::LineTokCount),
            live_changes_ptr: export!(Export::ChangesPtr),
        };
        Ok(Self { store, memory, input, exports })
    }

    /// Where the input starts in its memory (`inputPtr`).
    pub fn input(&self) -> usize {
        self.input
    }

    /// Bytes of linear memory.
    pub fn size(&self) -> usize {
        self.memory.data(&self.store).len()
    }

    pub fn grow(&mut self, pages: usize) -> Result<(), Error> {
        self.memory.grow(&mut self.store, pages as u64).map(|_| ()).map_err(failed)
    }

    pub fn read(&self, at: usize, out: &mut [u8]) {
        out.copy_from_slice(&self.memory.data(&self.store)[at..at + out.len()]);
    }

    pub fn write(&mut self, at: usize, bytes: &[u8]) {
        self.memory.data_mut(&mut self.store)[at..at + bytes.len()].copy_from_slice(bytes);
    }

    /// Calls `export` with `args` (as many as it takes); its result, 0 for
    /// none.
    pub fn call(&mut self, export: Export, args: &[i32]) -> Result<i32, Error> {
        let arg = |i: usize| args.get(i).copied().unwrap_or(0);
        let store = &mut self.store;
        let e = &self.exports;
        let result = match export {
            Export::Highlight => e.highlight.call(store, ()).map(|()| 0),
            Export::LiveStage => e.live_stage.call(store, arg(0)),
            Export::LiveInitDoc => e.live_init_doc.call(store, (arg(0), arg(1), arg(2))).map(|()| 0),
            Export::LiveApplyEdits => e.live_apply_edits.call(store, (arg(0), arg(1))).map(|()| 0),
            Export::LiveRun => e.live_run.call(store, (arg(0), arg(1), arg(2))),
            Export::LineCount => e.live_line_count.call(store, ()),
            Export::LineLen => e.live_line_len.call(store, arg(0)),
            Export::LineByteLen => e.live_line_byte_len.call(store, arg(0)),
            Export::LineFlags => e.live_line_flags.call(store, arg(0)),
            Export::LineTokPtr => e.live_line_tok_ptr.call(store, arg(0)),
            Export::LineTokCount => e.live_line_tok_count.call(store, arg(0)),
            Export::ChangesPtr => e.live_changes_ptr.call(store, ()),
        };
        result.map_err(failed)
    }
}
