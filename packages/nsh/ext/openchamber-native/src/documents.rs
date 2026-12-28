//! Reads SQLite, Parquet and delimited files with packages/ui's own document
//! calls (`previews/documentHost.ts`). The app's own JavaScript runs in
//! QuickJS, which has no WebAssembly for SQLite, would hold the page while it
//! parses a large file, and cannot hold one in its heap: the file comes here
//! in pieces.
//!
//! In a page the calls run in packages/ui's worker: `scripts/web-documents.mjs`
//! puts it beside the app and names it in the page's `openchamber-documents`
//! meta tag. On the desktop each open file has its own process, the Node of
//! the server folder running `scripts/document-reader.mjs`. It gets the
//! file's bytes and never its path, so a file of another computer opens the
//! same way, and a file that breaks the reader breaks nothing else.
//!
//! Both ends of its pipe carry frames: a kind byte, the payload's length as a
//! little-endian u32, the payload. To the reader kind 0 is a piece of the file
//! and kind 1 a call as JSON. From it kind 0 is a call's result as JSON and
//! kind 1 an error's text. The reader runs the calls in a worker, so that the
//! process ends with the app even in the middle of an endless query.
//!
//! A result keeps its first rows up to about 128 MB in the app's JavaScript,
//! where a cell takes some 32 bytes and up to 3 for each character. The rest
//! is left out, and `totalRows` still counts it, so the table says how many
//! rows it shows. A result still over 256 MB, as with giant column names, is
//! an error.

use nsh_core::prelude::*;

#[cfg(not(target_arch = "wasm32"))]
use process as reader;
#[cfg(target_arch = "wasm32")]
use browser as reader;

#[module]
pub struct Documents;

#[module]
impl Documents {
    /// Prepares to read one file. Null when this build has no reader.
    pub fn open() -> Later<Option<u32>> {
        let window = crate::app_window::id();
        crate::app_window::watch();
        Later::new(async move { Ok::<_, JsError>(reader::open(window).await) })
    }

    /// Adds the next piece of the file.
    pub fn send(file: u32, bytes: Vec<u8>) -> Later<()> {
        Later::new(async move { reader::send(file, bytes).await.map_err(JsError::Error) })
    }

    /// Runs `op` of packages/ui's `DocumentCalls` with the JSON `args`. The
    /// first call of a file gets the pieces sent before it as its `bytes`.
    /// Resolves to the result as JSON, with the rows the reader sent in
    /// pieces as its `rows`.
    pub fn call(file: u32, op: String, args: String) -> Later<String> {
        Later::new(async move { reader::call(file, op, args).await.map_err(JsError::Error) })
    }

    /// Lets go of the file. A call still running fails.
    pub fn close(file: u32) {
        reader::close(file);
    }
}

/// Lets go of the files of a window that closed, whose code can no longer do it.
pub(crate) fn window_closed(window: u32) {
    #[cfg(not(target_arch = "wasm32"))]
    process::window_closed(window);
    #[cfg(target_arch = "wasm32")]
    let _ = window;
}

#[cfg(not(target_arch = "wasm32"))]
mod process {
    use std::collections::HashMap;
    use std::io::{BufReader, Read, Write};
    use std::path::Path;
    use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::{Arc, LazyLock, Mutex, MutexGuard, PoisonError};

    use crate::sync::off_thread;

    const STOPPED: &str = "The document reader stopped";
    const PIECE: u8 = 0;
    const CALL: u8 = 1;
    const RESULT: u8 = 0;

    static NEXT: AtomicU32 = AtomicU32::new(1);
    static FILES: LazyLock<Mutex<HashMap<u32, File>>> = LazyLock::new(Mutex::default);

    struct File {
        window: u32,
        /// None while the process starts.
        reader: Option<Arc<Reader>>,
    }

    pub(super) struct Reader {
        child: Mutex<Child>,
        /// Held for a whole call, so answers come in the order of the calls.
        pipes: Mutex<(ChildStdin, BufReader<ChildStdout>)>,
    }

    impl Reader {
        pub(super) fn start(node: &Path, script: &Path) -> std::io::Result<Self> {
            let mut command = Command::new(node);
            command.arg(script).env_remove("NODE_OPTIONS").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
            }
            let mut child = command.spawn()?;
            let input = child.stdin.take().ok_or_else(|| std::io::Error::other("no stdin"))?;
            let output = child.stdout.take().ok_or_else(|| std::io::Error::other("no stdout"))?;
            Ok(Self { child: Mutex::new(child), pipes: Mutex::new((input, BufReader::new(output))) })
        }

        pub(super) fn send(&self, bytes: &[u8]) -> Result<(), String> {
            let mut pipes = self.pipes.lock().unwrap_or_else(PoisonError::into_inner);
            write_frame(&mut pipes.0, PIECE, bytes).map_err(|_| STOPPED.to_owned())
        }

        pub(super) fn call(&self, op: &str, args: &str) -> Result<String, String> {
            let request = format!(r#"{{"op":{},"args":{args}}}"#, serde_json::Value::from(op));
            let mut pipes = self.pipes.lock().unwrap_or_else(PoisonError::into_inner);
            write_frame(&mut pipes.0, CALL, request.as_bytes()).map_err(|_| STOPPED.to_owned())?;
            let (kind, answer) = read_frame(&mut pipes.1).map_err(|_| STOPPED.to_owned())?;
            if kind == RESULT { Ok(answer) } else { Err(answer) }
        }

        #[cfg(test)]
        pub(super) fn process(&self) -> u32 {
            self.child.lock().unwrap_or_else(PoisonError::into_inner).id()
        }

        pub(super) fn stop(&self) {
            let mut child = self.child.lock().unwrap_or_else(PoisonError::into_inner);
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    fn write_frame(input: &mut ChildStdin, kind: u8, payload: &[u8]) -> std::io::Result<()> {
        let length = u32::try_from(payload.len()).map_err(std::io::Error::other)?;
        let mut header = [kind, 0, 0, 0, 0];
        header[1..].copy_from_slice(&length.to_le_bytes());
        input.write_all(&header)?;
        input.write_all(payload)
    }

    fn read_frame(output: &mut impl Read) -> std::io::Result<(u8, String)> {
        let mut header = [0; 5];
        output.read_exact(&mut header)?;
        let [kind, length @ ..] = header;
        let mut payload = vec![0; u32::from_le_bytes(length) as usize];
        output.read_exact(&mut payload)?;
        Ok((kind, String::from_utf8(payload).map_err(std::io::Error::other)?))
    }

    fn files() -> MutexGuard<'static, HashMap<u32, File>> {
        FILES.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(super) fn file(id: u32) -> Result<Arc<Reader>, String> {
        files().get(&id).and_then(|file| file.reader.clone()).ok_or_else(|| STOPPED.to_owned())
    }

    /// Names the file before its process starts, so that a window which
    /// closes meanwhile takes the name away and the process ends here.
    pub(super) fn open_with(window: u32, start: impl FnOnce() -> Option<Reader>) -> Option<u32> {
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        files().insert(id, File { window, reader: None });
        let Some(reader) = start() else {
            files().remove(&id);
            return None;
        };
        let reader = Arc::new(reader);
        if let Some(file) = files().get_mut(&id) {
            file.reader = Some(reader);
            return Some(id);
        }
        reader.stop();
        None
    }

    pub async fn open(window: u32) -> Option<u32> {
        let start = || {
            let folder = crate::server_service::server_dir()?;
            let script = folder.join("documents.mjs");
            if !script.is_file() {
                return None;
            }
            Reader::start(&folder.join(if cfg!(windows) { "node.exe" } else { "node" }), &script).ok()
        };
        off_thread(move || open_with(window, start)).await.ok()?
    }

    pub async fn send(id: u32, bytes: Vec<u8>) -> Result<(), String> {
        let reader = file(id)?;
        off_thread(move || reader.send(&bytes)).await?
    }

    pub async fn call(id: u32, op: String, args: String) -> Result<String, String> {
        let reader = file(id)?;
        off_thread(move || reader.call(&op, &args)).await?
    }

    pub fn close(id: u32) {
        let file = files().remove(&id);
        if let Some(reader) = file.and_then(|file| file.reader) {
            std::thread::spawn(move || reader.stop());
        }
    }

    pub fn window_closed(window: u32) {
        let left: Vec<u32> = files().iter().filter(|(_, file)| file.window == window).map(|(id, _)| *id).collect();
        for id in left {
            close(id);
        }
    }
}

#[cfg(target_arch = "wasm32")]
mod browser {
    use std::cell::{Cell, RefCell};
    use std::collections::HashMap;

    use js_sys::futures::JsFuture;
    use js_sys::wasm_bindgen::{JsCast, JsValue};
    use js_sys::{Array, Function, Promise, Reflect, Uint8Array};

    /// The page's side of `documentProtocol.ts`, as `documentClient.ts` has
    /// it: one worker, a call per id. A worker that dies fails its calls, and
    /// the next call starts another.
    const CLIENT: &str = r#"
const address = document.querySelector('meta[name="openchamber-documents"]')?.content;
if (!address || typeof Worker !== "function") return null;
const MAX_ROWS_BYTES = 128 * 1024 * 1024;
const MAX_ANSWER_LENGTH = 256 * 1024 * 1024;
const pending = new Map();
let worker = null;
let nextId = 1;
const start = () => {
  const started = new Worker(new URL(address, document.baseURI), { type: "module", name: "documents" });
  started.addEventListener("message", ({ data }) => {
    const entry = pending.get(data.id);
    if (!entry) return;
    if (data.type === "chunk") {
      for (const row of data.value.rows) {
        for (const cell of row) entry.room -= 32 + 3 * cell.length;
        if (entry.room < 0) return;
        entry.rows.push(row);
      }
      return;
    }
    pending.delete(data.id);
    if (data.type !== "done") {
      entry.reject(new Error(data.message));
      return;
    }
    try {
      const text = JSON.stringify({ ...data.value, rows: entry.rows });
      if (text.length > MAX_ANSWER_LENGTH) throw new Error("The result is too large to show");
      entry.resolve(text);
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
  pending.set(id, { resolve, reject, rows: [], room: MAX_ROWS_BYTES });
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

    thread_local! {
        static NEXT: Cell<u32> = const { Cell::new(1) };
        /// The pieces of each open file, in the page's memory, until its first call takes them.
        static FILES: RefCell<HashMap<u32, Option<Vec<Uint8Array>>>> = RefCell::new(HashMap::new());
    }

    pub async fn open(_window: u32) -> Option<u32> {
        if !CLIENT_CALL.with(Option::is_some) {
            return None;
        }
        let id = NEXT.replace(NEXT.get().wrapping_add(1));
        FILES.with_borrow_mut(|files| files.insert(id, Some(Vec::new())));
        Some(id)
    }

    pub async fn send(id: u32, bytes: Vec<u8>) -> Result<(), String> {
        FILES.with_borrow_mut(|files| {
            let pieces = files.get_mut(&id).and_then(Option::as_mut).ok_or("The file is closed")?;
            pieces.push(Uint8Array::from(bytes.as_slice()));
            Ok(())
        })
    }

    pub fn close(id: u32) {
        FILES.with_borrow_mut(|files| files.remove(&id));
    }

    fn join(pieces: &[Uint8Array]) -> Uint8Array {
        let bytes = Uint8Array::new_with_length(pieces.iter().map(Uint8Array::length).sum());
        let mut at = 0;
        for piece in pieces {
            bytes.set(piece, at);
            at += piece.length();
        }
        bytes
    }

    pub async fn call(id: u32, op: String, args: String) -> Result<String, String> {
        let pieces = FILES.with_borrow_mut(|files| files.get_mut(&id).and_then(Option::take));
        let bytes = pieces.map_or(JsValue::NULL, |pieces| join(&pieces).into());
        let answer: Promise = CLIENT_CALL.with(|call| {
            let call = call.as_ref().ok_or("This page has no document worker")?;
            let answer = call.apply(&JsValue::UNDEFINED, &Array::of3(&op.into(), &args.into(), &bytes)).map_err(|error| describe(&error))?;
            Ok::<Promise, String>(answer.unchecked_into())
        })?;
        let result = JsFuture::from(answer).await.map_err(|error| describe(&error))?;
        result.as_string().ok_or_else(|| "The document worker gave no answer".into())
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use std::path::{Path, PathBuf};
    use std::process::Command;
    use std::sync::{Arc, LazyLock};
    use std::time::{Duration, Instant};

    use serde_json::{Value, json};

    use super::process::{self, Reader};

    /// The reader a package carries, built once from this checkout.
    static BUNDLE: LazyLock<PathBuf> = LazyLock::new(|| {
        let folder = std::env::temp_dir().join(format!("openchamber-documents-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../scripts/desktop-documents.mjs");
        assert!(Command::new("bun").arg(script).arg(&folder).status().unwrap().success());
        folder.join("documents.mjs")
    });

    fn fixture(name: &str) -> Vec<u8> {
        std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/data-files").join(name)).unwrap()
    }

    fn sent(bytes: &[u8]) -> Reader {
        let reader = Reader::start(Path::new("node"), &BUNDLE).unwrap();
        for piece in bytes.chunks(64 * 1024 - 7) {
            reader.send(piece).unwrap();
        }
        reader
    }

    fn ask(reader: &Reader, op: &str, args: Value) -> Result<Value, String> {
        reader.call(op, &args.to_string()).map(|answer| serde_json::from_str(&answer).unwrap())
    }

    fn once(bytes: &[u8], op: &str, args: Value) -> Result<Value, String> {
        let reader = sent(bytes);
        let answer = ask(&reader, op, args);
        reader.stop();
        answer
    }

    #[test]
    fn a_database_lists_its_tables_and_answers_queries() {
        let reader = sent(&fixture("orders.sqlite"));
        assert_eq!(ask(&reader, "sqlite.open", json!({ "database": "a" })).unwrap()["tables"], json!(["orders", "large"]));
        let query = |query: &str| ask(&reader, "sqlite.query", json!({ "database": "a", "query": query, "rowCap": 2 }));
        let all = query("SELECT * FROM orders").unwrap();
        assert_eq!(all["columns"], json!(["id", "name", "amount"]));
        assert_eq!(all["rows"], json!([["1", "Order A", "10.5"], ["2", "Order B", "20.25"]]));
        assert_eq!(all["totalRows"], 3);
        assert!(query("SELECT * FROM missing").unwrap_err().contains("no such table: missing"));
        assert_eq!(query("SELECT name FROM orders WHERE id = 3").unwrap()["rows"], json!([["Замовлення В"]]));
        reader.stop();
    }

    #[test]
    fn a_parquet_file_gives_its_columns_and_rows() {
        let table = once(&fixture("types.parquet"), "parquet.read", json!({ "rowCap": 10 })).unwrap();
        assert_eq!(table["columns"][0], "id");
        assert_eq!(table["columns"].as_array().unwrap().len(), 11);
        assert_eq!(table["totalRows"], 2);
        assert_eq!(table["rows"][0][0], "6");
    }

    #[test]
    fn a_delimited_file_larger_than_the_text_limit_opens() {
        let mut csv = String::from("id,name\n");
        for row in 0..600_000 {
            csv.push_str(&format!("{row},\"Order, {row}\"\n"));
        }
        assert!(csv.len() > 10 * 1024 * 1024);
        let table = once(csv.as_bytes(), "delimited.read", json!({ "path": "/a.csv", "rowCap": 3 })).unwrap();
        assert_eq!(table["columns"], json!(["id", "name"]));
        assert_eq!(table["rows"][2], json!(["2", "Order, 2"]));
        assert_eq!(table["totalRows"], 600_000);
    }

    #[test]
    fn damaged_files_are_refused() {
        let mut database = fixture("orders.sqlite");
        database[100..].fill(0x5a);
        assert!(once(&database, "sqlite.open", json!({ "database": "a" })).is_err());
        assert!(once(b"not a database", "sqlite.open", json!({ "database": "a" })).is_err());
        assert!(once(b"", "sqlite.open", json!({ "database": "a" })).is_err());
        let parquet = fixture("types.parquet");
        assert!(once(&parquet[..parquet.len() / 2], "parquet.read", json!({ "rowCap": 10 })).is_err());
    }

    #[test]
    fn stopping_ends_a_query_that_never_would() {
        let reader = Arc::new(sent(&fixture("orders.sqlite")));
        ask(&reader, "sqlite.open", json!({ "database": "a" })).unwrap();
        let asked = Arc::clone(&reader);
        let endless = std::thread::spawn(move || {
            ask(&asked, "sqlite.query", json!({ "database": "a", "query": ENDLESS, "rowCap": 1 }))
        });
        std::thread::sleep(Duration::from_millis(500));
        assert!(!endless.is_finished());
        reader.stop();
        assert_eq!(endless.join().unwrap().unwrap_err(), "The document reader stopped");
    }

    const ENDLESS: &str = "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT * FROM n";

    fn lives(process: u32) -> bool {
        Command::new("kill").args(["-0", &process.to_string()]).stderr(std::process::Stdio::null()).status().unwrap().success()
    }

    #[test]
    fn a_window_that_closes_ends_its_readers_and_no_others() {
        let open = |window| {
            let reader = sent(&fixture("orders.sqlite"));
            ask(&reader, "sqlite.open", json!({ "database": "a" })).unwrap();
            let process = reader.process();
            (process::open_with(window, || Some(reader)).unwrap(), process)
        };
        let ((id, closed), (other, kept)) = (open(9_001), open(9_002));
        let reader = process::file(id).unwrap();
        let endless = std::thread::spawn(move || ask(&reader, "sqlite.query", json!({ "database": "a", "query": ENDLESS, "rowCap": 1 })));
        std::thread::sleep(Duration::from_millis(500));
        assert!(!endless.is_finished() && lives(closed));
        super::window_closed(9_001);
        assert_eq!(endless.join().unwrap().unwrap_err(), "The document reader stopped");
        assert!(process::file(id).is_err());
        assert!(lives(kept) && process::file(other).is_ok());
        process::file(other).unwrap().stop();
        super::window_closed(9_002);
    }

    #[test]
    fn a_window_that_closes_while_its_reader_starts_leaves_no_process() {
        let mut process = 0;
        let opened = process::open_with(9_003, || {
            let reader = sent(b"");
            process = reader.process();
            assert!(lives(process));
            super::window_closed(9_003);
            Some(reader)
        });
        assert_eq!(opened, None);
        assert!(!lives(process));
    }

    #[test]
    fn a_result_keeps_the_rows_that_fit_and_counts_them_all() {
        let line = format!("{}\n", vec!["abc"; 40].join(","));
        let csv = line.repeat(100_001);
        let table = once(csv.as_bytes(), "delimited.read", json!({ "path": "/a.csv", "rowCap": 100_000 })).unwrap();
        assert_eq!(table["rows"].as_array().unwrap().len(), 128 * 1024 * 1024 / (40 * (32 + 3 * 3)));
        assert_eq!(table["totalRows"], 100_000);
    }

    /// The app is gone when its end of the pipe is: the process must not outlive it, whatever it is doing.
    #[test]
    fn the_process_ends_with_the_app_in_the_middle_of_a_query() {
        use std::io::Write;
        let mut child = Command::new("node").arg(&*BUNDLE).stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::null()).spawn().unwrap();
        let mut input = child.stdin.take().unwrap();
        for (kind, payload) in [
            (0, fixture("orders.sqlite")),
            (1, json!({ "op": "sqlite.open", "args": { "database": "a" } }).to_string().into_bytes()),
            (1, json!({ "op": "sqlite.query", "args": { "database": "a", "query": ENDLESS, "rowCap": 1 } }).to_string().into_bytes()),
        ] {
            input.write_all(&[kind]).unwrap();
            input.write_all(&(payload.len() as u32).to_le_bytes()).unwrap();
            input.write_all(&payload).unwrap();
        }
        std::thread::sleep(Duration::from_millis(1500));
        assert!(child.try_wait().unwrap().is_none());
        drop(input);
        let left = Instant::now();
        while child.try_wait().unwrap().is_none() {
            if left.elapsed() > Duration::from_secs(5) {
                child.kill().unwrap();
                panic!("the reader outlived the app");
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}
