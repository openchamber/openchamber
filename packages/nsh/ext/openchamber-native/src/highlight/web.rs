//! `highlights.wasm` on the page's own WebAssembly, where the app runs in a
//! browser: compiled once (`new WebAssembly.Module`, synchronous; Chromium
//! allows it on the main thread up to 8 MB since 115, the module is 397 KB),
//! instantiated per highlighter, through js-sys alone.
//!
//! The module's `env.is_id_start` / `env.is_id_continue` imports are the
//! glue's: JavaScript that decodes the UTF-8 character at `(ptr, len)` in
//! the instance's memory and tests it with `/^\p{ID_Start}$/u` and
//! `/^[\u200C\u200D\p{ID_Continue}]$/u`. They are made by one `new
//! Function`, which a page whose content security policy forbids
//! `'unsafe-eval'` refuses: the highlighter is then unavailable there and
//! nsh-base keeps its own highlighting. The other imports lex languages a
//! page registers itself; there are none, so they answer 0, as the glue's do.

use js_sys::{
    Array, Function, Object, Reflect, Uint8Array, WebAssembly,
    wasm_bindgen::{JsCast, JsValue},
};

use super::engine::{Error, Export, WASM};

/// Makes one instance's imports and the call that hands them its memory.
const IMPORTS: &str = r#"
const start = /^\p{ID_Start}$/u;
const next = /^[\u200C\u200D\p{ID_Continue}]$/u;
let memory = null;
let bytes = null;
const test = (ptr, len, re) => {
  if (bytes === null || bytes.buffer !== memory.buffer) bytes = new Uint8Array(memory.buffer);
  const b = bytes;
  let cp;
  if (len === 2) cp = (b[ptr] & 31) << 6 | b[ptr + 1] & 63;
  else if (len === 3) cp = (b[ptr] & 15) << 12 | (b[ptr + 1] & 63) << 6 | b[ptr + 2] & 63;
  else cp = (b[ptr] & 7) << 18 | (b[ptr + 1] & 63) << 12 | (b[ptr + 2] & 63) << 6 | b[ptr + 3] & 63;
  if (cp > 1114111) return 0;
  return re.test(String.fromCodePoint(cp)) ? 1 : 0;
};
return {
  imports: { env: { is_id_start: (ptr, len) => test(ptr, len, start), is_id_continue: (ptr, len) => test(ptr, len, next), lex_line: () => 0, fence_language: () => 0, fence_lex: () => 0 } },
  setMemory: (m) => { memory = m; bytes = null; },
};
"#;

/// The compiled module and the imports' maker, once per page.
struct Compiled {
    module: WebAssembly::Module,
    imports: Function,
}

fn describe(error: JsValue) -> Error {
    super::engine::failed(
        error
            .dyn_ref::<js_sys::Error>()
            .map(|e| String::from(e.message()))
            .or_else(|| error.as_string())
            .unwrap_or_else(|| format!("{error:?}")),
    )
}

thread_local! {
    static COMPILED: Result<Compiled, Error> = (|| {
        let bytes = Uint8Array::from(WASM);
        let module = WebAssembly::Module::new(&bytes).map_err(describe)?;
        // `new Function("", IMPORTS)`, caught: a page that forbids
        // 'unsafe-eval' throws here.
        let constructor: Function = get(&js_sys::global(), "Function")?.unchecked_into();
        let imports: Function = Reflect::construct(&constructor, &Array::of2(&JsValue::from_str(""), &JsValue::from_str(IMPORTS)))
            .map_err(describe)?
            .unchecked_into();
        Ok(Compiled { module, imports })
    })();
}

fn get(target: &JsValue, key: &str) -> Result<JsValue, Error> {
    Reflect::get(target, &JsValue::from_str(key)).map_err(describe)
}

/// One instance, its memory and exports.
pub struct Wasm {
    memory: WebAssembly::Memory,
    input: usize,
    exports: Vec<Function>,
}

// SAFETY: wasm32-unknown-unknown without the `atomics` feature has one
// thread; the service's mutex is never contended across threads here, and
// the JS objects never leave it.
#[cfg(not(target_feature = "atomics"))]
unsafe impl Send for Wasm {}

/// In `Export`'s order, so `export as usize` finds its function.
const EXPORTS: [Export; 12] = [
    Export::Highlight,
    Export::LiveStage,
    Export::LiveInitDoc,
    Export::LiveApplyEdits,
    Export::LiveRun,
    Export::LineCount,
    Export::LineLen,
    Export::LineByteLen,
    Export::LineFlags,
    Export::LineTokPtr,
    Export::LineTokCount,
    Export::ChangesPtr,
];

impl Wasm {
    pub fn new() -> Result<Self, Error> {
        COMPILED.with(|compiled| {
            let compiled = compiled.as_ref().map_err(Clone::clone)?;
            let made = Reflect::apply(&compiled.imports, &JsValue::UNDEFINED, &Array::new()).map_err(describe)?;
            let imports: Object = get(&made, "imports")?.unchecked_into();
            let instance = WebAssembly::Instance::new(&compiled.module, &imports).map_err(describe)?;
            let exports = instance.exports();
            let memory: WebAssembly::Memory = get(&exports, "memory")?
                .dyn_into()
                .map_err(|_| super::engine::failed("no memory export"))?;
            let set_memory: Function = get(&made, "setMemory")?.unchecked_into();
            Reflect::apply(&set_memory, &JsValue::UNDEFINED, &Array::of1(&memory)).map_err(describe)?;
            let input = get(&get(&exports, "inputPtr")?, "value")?
                .as_f64()
                .ok_or_else(|| super::engine::failed("no inputPtr export"))? as usize;
            let exports = EXPORTS
                .iter()
                .map(|export| {
                    get(&exports, export.name())?
                        .dyn_into::<Function>()
                        .map_err(|_| super::engine::failed(format!("no export {}", export.name())))
                })
                .collect::<Result<_, Error>>()?;
            Ok(Self { memory, input, exports })
        })
    }

    fn bytes(&self) -> Uint8Array {
        Uint8Array::new(&self.memory.buffer())
    }

    /// Where the input starts in its memory (`inputPtr`).
    pub fn input(&self) -> usize {
        self.input
    }

    /// Bytes of linear memory.
    pub fn size(&self) -> usize {
        self.bytes().length() as usize
    }

    /// `memory.grow(pages)`, caught: a browser that refuses the memory
    /// throws (js-sys' `Memory::grow` binds no `catch`, and the throw would
    /// pass the service's error handling).
    pub fn grow(&mut self, pages: usize) -> Result<(), Error> {
        let grow: Function = get(&self.memory, "grow")?.unchecked_into();
        Reflect::apply(&grow, &self.memory, &Array::of1(&JsValue::from(pages as u32))).map_err(describe)?;
        Ok(())
    }

    /// The bytes from `at` into `out`; what lies past the memory reads as
    /// zero (`copy_to` stops the module on a length that differs).
    pub fn read(&self, at: usize, out: &mut [u8]) {
        out.fill(0);
        let bytes = self.bytes();
        let end = (at + out.len()).min(bytes.length() as usize);
        if at < end {
            bytes.subarray(at as u32, end as u32).copy_to(&mut out[..end - at]);
        }
    }

    /// `bytes` at `at`, as far as the memory reaches.
    pub fn write(&mut self, at: usize, bytes: &[u8]) {
        let memory = self.bytes();
        let end = (at + bytes.len()).min(memory.length() as usize);
        if at < end {
            memory.subarray(at as u32, end as u32).copy_from(&bytes[..end - at]);
        }
    }

    /// Calls `export` with `args`, caught (a trap throws a
    /// `WebAssembly.RuntimeError`); its result, 0 for none.
    pub fn call(&mut self, export: Export, args: &[i32]) -> Result<i32, Error> {
        let index = export as usize;
        let list = Array::new();
        for arg in args {
            list.push(&JsValue::from(*arg));
        }
        let result = Reflect::apply(&self.exports[index], &JsValue::UNDEFINED, &list).map_err(describe)?;
        Ok(result.as_f64().map_or(0, |n| n as i32))
    }
}
