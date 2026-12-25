//! The worker packages/ui reads SQLite, Parquet and delimited files in
//! (`previews/document.worker.ts`), for the app in a page. The app's own
//! JavaScript runs in QuickJS, which has no WebAssembly for SQLite and would
//! hold the page while it parses a large file. `scripts/web-documents.mjs`
//! puts the worker beside the app and names it in the page's
//! `openchamber-documents` meta tag; it starts with the first file.

use nsh_core::prelude::*;

#[module]
pub struct Documents;

#[module]
impl Documents {
    /// Whether this page has the document worker.
    pub fn available() -> bool {
        #[cfg(target_arch = "wasm32")]
        return browser::available();
        #[cfg(not(target_arch = "wasm32"))]
        false
    }

    /// Runs `op` of packages/ui's `DocumentCalls` with the JSON `args`, and
    /// `bytes` as its `bytes`. Resolves to the result as JSON, with the rows
    /// the worker sent in pieces as its `rows`.
    pub fn call(op: String, args: String, bytes: Option<Vec<u8>>) -> Later<String> {
        #[cfg(target_arch = "wasm32")]
        return Later::new(async move { browser::call(&op, &args, bytes).await.map_err(JsError::Error) });
        #[cfg(not(target_arch = "wasm32"))]
        Later::new(async move {
            let _ = (op, args, bytes);
            Err::<String, _>(JsError::Error("Document files open in the browser only".into()))
        })
    }
}

#[cfg(target_arch = "wasm32")]
mod browser {
    use js_sys::futures::JsFuture;
    use js_sys::wasm_bindgen::{JsCast, JsValue};
    use js_sys::{Array, Function, Promise, Reflect, Uint8Array};

    /// The page's side of `documentProtocol.ts`, as `documentClient.ts` has
    /// it: one worker, a call per id. A worker that dies fails its calls, and
    /// the next call starts another.
    const CLIENT: &str = r#"
const address = document.querySelector('meta[name="openchamber-documents"]')?.content;
if (!address || typeof Worker !== "function") return null;
const pending = new Map();
let worker = null;
let nextId = 1;
const start = () => {
  const started = new Worker(new URL(address, document.baseURI), { type: "module", name: "documents" });
  started.addEventListener("message", ({ data }) => {
    const entry = pending.get(data.id);
    if (!entry) return;
    if (data.type === "chunk") {
      for (const row of data.value.rows) entry.rows.push(row);
      return;
    }
    pending.delete(data.id);
    if (data.type !== "done") {
      entry.reject(new Error(data.message));
      return;
    }
    try {
      entry.resolve(JSON.stringify({ ...data.value, rows: entry.rows }));
    } catch (error) {
      entry.reject(error);
    }
  });
  started.addEventListener("error", () => {
    started.terminate();
    if (worker === started) worker = null;
    for (const entry of pending.values()) entry.reject(new Error("The document worker stopped"));
    pending.clear();
  });
  return started;
};
return (op, json, bytes) => new Promise((resolve, reject) => {
  worker ??= start();
  const id = nextId;
  nextId += 1;
  const args = JSON.parse(json);
  if (bytes) args.bytes = bytes;
  pending.set(id, { resolve, reject, rows: [] });
  worker.postMessage({ id, op, args }, bytes ? [bytes.buffer] : []);
});
"#;

    fn describe(error: &JsValue) -> String {
        error
            .dyn_ref::<js_sys::Error>()
            .map(|error| String::from(error.message()))
            .unwrap_or_else(|| "The document worker failed".into())
    }

    thread_local! {
        static CLIENT_CALL: Option<Function> = (|| {
            let constructor: Function = Reflect::get(&js_sys::global(), &"Function".into()).ok()?.dyn_into().ok()?;
            // A page that forbids 'unsafe-eval' throws here.
            let make: Function = Reflect::construct(&constructor, &Array::of1(&CLIENT.into())).ok()?.dyn_into().ok()?;
            make.apply(&JsValue::UNDEFINED, &Array::new()).ok()?.dyn_into().ok()
        })();
    }

    pub fn available() -> bool {
        CLIENT_CALL.with(Option::is_some)
    }

    pub async fn call(op: &str, args: &str, bytes: Option<Vec<u8>>) -> Result<String, String> {
        let answer: Promise = CLIENT_CALL.with(|call| {
            let call = call.as_ref().ok_or("This page has no document worker")?;
            let bytes = bytes.map_or(JsValue::NULL, |bytes| Uint8Array::from(bytes.as_slice()).into());
            let answer = call.apply(&JsValue::UNDEFINED, &Array::of3(&op.into(), &args.into(), &bytes)).map_err(|error| describe(&error))?;
            Ok::<Promise, String>(answer.unchecked_into())
        })?;
        let result = JsFuture::from(answer).await.map_err(|error| describe(&error))?;
        result.as_string().ok_or_else(|| "The document worker gave no answer".into())
    }
}
