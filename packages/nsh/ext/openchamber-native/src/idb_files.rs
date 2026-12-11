//! What TSX imports as `IdbFiles` from `openchamber-native`: the disk half of
//! the app's IndexedDB (`src/host/indexeddb`, its one caller). The JS side
//! keeps each database in memory and hands this module one opaque payload
//! per committed transaction; this module makes it durable.
//!
//! A database is one file, `<data dir>/indexeddb/<hex of its name>.log`: a
//! 16-byte header (magic, then a random file id) and frames, each
//! `[length u32 LE][FNV-1a 64 of the payload, u64 LE][payload]`. `append`
//! writes a frame and syncs it before it resolves, so a transaction the JS
//! side reports complete survives a crash or a restart. A frame cut short by
//! a crash fails its length or checksum and is cut off on the next read; the
//! frames before it stay. `replace` (compaction) writes a new file beside the
//! old one, syncs it and renames it over, so a crash leaves one or the other.
//!
//! Several VMs, windows or processes may hold the same database. Every call
//! runs under a process-wide mutex and an exclusive lock on
//! `indexeddb/.lock`, and every write names the file id and the length the
//! caller last saw: a file another writer changed since rejects with
//! `ERR_IDB_STALE`, so the caller rereads instead of writing over a state it
//! never saw. Nothing here is a fallback: a failed write rejects
//! (`ERR_IDB_WRITE`) and leaves the file as it was before the call.
//!
//! A rejection always means the transaction is not in the file, so an abort
//! the caller reports never comes back on the next read. Where that cannot be
//! made to hold, the call says so instead: once a new file is renamed into
//! place its transaction is in the file, so a failed sync of the directory
//! after it resolves with `durable: false` (the name may not survive a power
//! loss) rather than rejecting; and an append whose failed write cannot be cut
//! back off the file rejects with `ERR_IDB_UNCERTAIN`, after which the caller
//! must stop writing and reread the file.

use std::collections::hash_map::RandomState;
use std::fs::{self, File, OpenOptions};
use std::hash::{BuildHasher, Hasher};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use nsh_core::prelude::*;

/// The platform has no data directory (the web).
pub const UNAVAILABLE: &str = "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM";
/// The file changed since the caller last read it.
pub const STALE: &str = "ERR_IDB_STALE";
/// Writing or syncing failed; the file is as it was.
pub const WRITE: &str = "ERR_IDB_WRITE";
/// Reading failed.
pub const READ: &str = "ERR_IDB_READ";
/// An append failed and could not be cut back off: the file may hold it.
pub const UNCERTAIN: &str = "ERR_IDB_UNCERTAIN";
/// The file is not one this module wrote.
pub const CORRUPT: &str = "ERR_IDB_CORRUPT";
/// A name or payload this module cannot keep.
pub const INVALID: &str = "ERR_IDB_INVALID";

const MAGIC: &[u8; 8] = b"OCIDB\0\0\x01";
const HEADER: u64 = 16;
const FRAME_HEAD: u64 = 12;
/// Longest database name in UTF-8 bytes: its hex stays a valid file name.
const MAX_NAME: usize = 100;
const DIR: &str = "indexeddb";

static PROCESS: Mutex<()> = Mutex::new(());

/// Where a file stands: its id (`""` when there is none) and its length.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct IdbPosition {
    /// The file's id, 16 hex digits; empty when the database has no file.
    pub file: String,
    /// The file's length in bytes, where the next frame goes.
    pub end: f64,
    /// Whether the write is synced, its directory entry included. `false` only
    /// when a new file was renamed into place and syncing its directory
    /// failed: the data is in the file, its name may not survive a power loss.
    pub durable: bool,
}

fn fail(code: &'static str, message: impl Into<String>) -> JsError {
    JsError::Error(message.into()).with_code(code)
}

fn fnv(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash
}

fn root() -> Result<PathBuf, JsError> {
    nsh_core::data_dir()
        .map(|dir| dir.join(DIR))
        .ok_or_else(|| fail(UNAVAILABLE, "IndexedDB has no data directory on this platform"))
}

fn file_name(name: &str) -> Result<String, JsError> {
    if name.len() > MAX_NAME {
        return Err(JsError::Type(format!("a database name is at most {MAX_NAME} UTF-8 bytes")).with_code(INVALID));
    }
    let hex: String = name.bytes().map(|b| format!("{b:02x}")).collect();
    Ok(format!("{hex}.log"))
}

fn name_of(file: &str) -> Option<String> {
    let hex = file.strip_suffix(".log")?;
    if hex.len() % 2 != 0 {
        return None;
    }
    let bytes: Option<Vec<u8>> = (0..hex.len()).step_by(2).map(|i| u8::from_str_radix(hex.get(i..i + 2)?, 16).ok()).collect();
    String::from_utf8(bytes?).ok()
}

fn new_id() -> u64 {
    let mut hasher = RandomState::new().build_hasher();
    hasher.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
    hasher.write_u32(std::process::id());
    match hasher.finish() {
        0 => 1,
        id => id,
    }
}

fn id_text(id: u64) -> String {
    format!("{id:016x}")
}

fn frame(payload: &[u8]) -> Result<Vec<u8>, JsError> {
    let len = u32::try_from(payload.len()).map_err(|_| JsError::Range("a transaction is over 4 GiB".into()).with_code(INVALID))?;
    let mut out = Vec::with_capacity(payload.len() + FRAME_HEAD as usize);
    out.extend_from_slice(&len.to_le_bytes());
    out.extend_from_slice(&fnv(payload).to_le_bytes());
    out.extend_from_slice(payload);
    Ok(out)
}

/// Holds the process mutex and the cross-process lock while it lives.
struct Locked {
    dir: PathBuf,
    _lock: File,
    _guard: std::sync::MutexGuard<'static, ()>,
}

fn lock(dir: PathBuf) -> Result<Locked, JsError> {
    let guard = PROCESS.lock().unwrap_or_else(|e| e.into_inner());
    fs::create_dir_all(&dir).map_err(|e| fail(WRITE, format!("IndexedDB directory: {e}")))?;
    let lock = OpenOptions::new().create(true).truncate(false).write(true).open(dir.join(".lock")).map_err(|e| fail(WRITE, format!("IndexedDB lock: {e}")))?;
    lock.lock().map_err(|e| fail(WRITE, format!("IndexedDB lock: {e}")))?;
    Ok(Locked { dir, _lock: lock, _guard: guard })
}

fn sync_dir(dir: &Path) -> io::Result<()> {
    #[cfg(unix)]
    File::open(dir)?.sync_all()?;
    #[cfg(not(unix))]
    let _ = dir;
    Ok(())
}

/// A file's header id, or `None` when it has none.
fn header(file: &mut File) -> Result<Option<u64>, JsError> {
    let len = file.metadata().map_err(|e| fail(READ, e.to_string()))?.len();
    if len == 0 {
        return Ok(None);
    }
    let mut head = [0u8; HEADER as usize];
    file.seek(SeekFrom::Start(0)).and_then(|_| file.read_exact(&mut head)).map_err(|_| fail(CORRUPT, "an IndexedDB file has no header"))?;
    if &head[..8] != MAGIC {
        return Err(fail(CORRUPT, "an IndexedDB file is not one the app wrote"));
    }
    let mut id = [0u8; 8];
    id.copy_from_slice(&head[8..]);
    Ok(Some(u64::from_le_bytes(id)))
}

/// The whole frames of `bytes` (read from `start`), and where the last
/// whole one ends.
fn frames(bytes: &[u8], start: u64) -> (Vec<u8>, u64) {
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0usize;
    while bytes.len() - at >= FRAME_HEAD as usize {
        let len = u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap_or([0; 4])) as usize;
        let sum = u64::from_le_bytes(bytes[at + 4..at + 12].try_into().unwrap_or([0; 8]));
        let body = at + FRAME_HEAD as usize;
        let Some(payload) = bytes.get(body..body + len) else { break };
        if fnv(payload) != sum {
            break;
        }
        out.extend_from_slice(&(len as u32).to_le_bytes());
        out.extend_from_slice(payload);
        at = body + len;
    }
    (out, start + at as u64)
}

/// `read`'s answer: `[kind u8: 0 the frames after the offset asked, 1 the
/// whole file][file id u64 LE, 0 for none][end u64 LE]`, then each frame's
/// payload as `[length u32 LE][payload]`.
fn read_at(dir: PathBuf, name: &str, file_id: &str, offset: u64) -> Result<Vec<u8>, JsError> {
    let locked = lock(dir)?;
    let path = locked.dir.join(file_name(name)?);
    let answer = |kind: u8, id: u64, end: u64, body: &[u8]| {
        let mut out = Vec::with_capacity(17 + body.len());
        out.push(kind);
        out.extend_from_slice(&id.to_le_bytes());
        out.extend_from_slice(&end.to_le_bytes());
        out.extend_from_slice(body);
        out
    };
    let mut file = match OpenOptions::new().read(true).write(true).open(&path) {
        Ok(file) => file,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(answer(1, 0, 0, &[])),
        Err(e) => return Err(fail(READ, e.to_string())),
    };
    let Some(id) = header(&mut file)? else { return Ok(answer(1, 0, 0, &[])) };
    let len = file.metadata().map_err(|e| fail(READ, e.to_string()))?.len();
    let tail = id_text(id) == file_id && offset >= HEADER && offset <= len;
    let start = if tail { offset } else { HEADER };
    let mut bytes = Vec::with_capacity((len - start) as usize);
    file.seek(SeekFrom::Start(start)).and_then(|_| file.read_to_end(&mut bytes)).map_err(|e| fail(READ, e.to_string()))?;
    let (body, end) = frames(&bytes, start);
    if end < len {
        // A frame a crash cut short: never acknowledged, so dropped.
        file.set_len(end).and_then(|_| file.sync_all()).map_err(|e| fail(WRITE, format!("dropping a torn IndexedDB frame: {e}")))?;
    }
    Ok(answer(if tail { 0 } else { 1 }, id, end, &body))
}

/// Checks that the file is where the caller saw it, and opens it.
fn expect(path: &Path, file_id: &str, offset: u64) -> Result<Option<File>, JsError> {
    let mut file = match OpenOptions::new().read(true).write(true).open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            return if file_id.is_empty() { Ok(None) } else { Err(fail(STALE, "the IndexedDB file was removed by another writer")) };
        }
        Err(e) => return Err(fail(READ, e.to_string())),
    };
    let id = header(&mut file)?;
    let len = file.metadata().map_err(|e| fail(READ, e.to_string()))?.len();
    match id {
        None if file_id.is_empty() => Ok(None),
        Some(id) if id_text(id) == file_id && len == offset => Ok(Some(file)),
        _ => Err(fail(STALE, "the IndexedDB file was changed by another writer")),
    }
}

/// Writes a new file with one frame beside `path` and renames it over.
fn write_new(dir: &Path, path: &Path, payload: &[u8]) -> Result<IdbPosition, JsError> {
    let id = new_id();
    let mut bytes = Vec::with_capacity(payload.len() + 28);
    bytes.extend_from_slice(MAGIC);
    bytes.extend_from_slice(&id.to_le_bytes());
    bytes.extend_from_slice(&frame(payload)?);
    let temp = path.with_extension("tmp");
    let written = (|| {
        let mut file = File::create(&temp)?;
        file.write_all(&bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, path)
    })();
    if let Err(e) = written {
        let _ = fs::remove_file(&temp);
        return Err(fail(WRITE, format!("writing an IndexedDB file: {e}")));
    }
    // Renamed: the frame is in the file under its final name, so rejecting now
    // would report an abort the next read replays.
    let durable = sync_dir(dir).is_ok();
    Ok(IdbPosition { file: id_text(id), end: bytes.len() as f64, durable })
}

fn append_at(dir: PathBuf, name: &str, file_id: &str, offset: u64, payload: &[u8]) -> Result<IdbPosition, JsError> {
    let locked = lock(dir)?;
    let path = locked.dir.join(file_name(name)?);
    let Some(mut file) = expect(&path, file_id, offset)? else { return write_new(&locked.dir, &path, payload) };
    let bytes = frame(payload)?;
    let written = file.seek(SeekFrom::Start(offset)).and_then(|_| file.write_all(&bytes)).and_then(|_| file.sync_data());
    if let Err(e) = written {
        // Leave the file as it was. When the frame cannot be cut back off, the
        // whole frame may be there (a failed sync after a full write) and the
        // next read would replay it: that is no abort, so say it is unknown.
        if let Err(cut) = file.set_len(offset).and_then(|_| file.sync_all()) {
            return Err(fail(UNCERTAIN, format!("writing an IndexedDB transaction failed ({e}) and could not be undone ({cut})")));
        }
        return Err(fail(WRITE, format!("writing an IndexedDB transaction: {e}")));
    }
    Ok(IdbPosition { file: file_id.to_owned(), end: (offset + bytes.len() as u64) as f64, durable: true })
}

fn replace_at(dir: PathBuf, name: &str, file_id: &str, offset: u64, payload: &[u8]) -> Result<IdbPosition, JsError> {
    let locked = lock(dir)?;
    let path = locked.dir.join(file_name(name)?);
    expect(&path, file_id, offset)?;
    write_new(&locked.dir, &path, payload)
}

fn remove_at(dir: PathBuf, name: &str) -> Result<bool, JsError> {
    let locked = lock(dir)?;
    let path = locked.dir.join(file_name(name)?);
    let _ = fs::remove_file(path.with_extension("tmp"));
    match fs::remove_file(&path) {
        // Removed: rejecting now would leave the caller holding data the next
        // read no longer finds.
        Ok(()) => {
            let _ = sync_dir(&locked.dir);
            Ok(true)
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(fail(WRITE, format!("removing an IndexedDB file: {e}"))),
    }
}

fn names_at(dir: PathBuf) -> Result<Vec<String>, JsError> {
    let locked = lock(dir)?;
    let mut names: Vec<String> = fs::read_dir(&locked.dir)
        .map_err(|e| fail(READ, e.to_string()))?
        .filter_map(|entry| entry.ok()?.file_name().to_str().and_then(name_of))
        .collect();
    names.sort();
    Ok(names)
}

fn offset_of(value: f64) -> Result<u64, JsError> {
    if value.is_finite() && value >= 0.0 && value.fract() == 0.0 && value < 9_007_199_254_740_992.0 {
        Ok(value as u64)
    } else {
        Err(JsError::Range("an IndexedDB file offset is a whole number of bytes".into()).with_code(INVALID))
    }
}

async fn run<R: Send + 'static>(work: impl FnOnce() -> Result<R, JsError> + Send + 'static) -> Result<R, JsError> {
    match crate::sync::off_thread(work).await {
        Ok(result) => result,
        Err(_) => Err(fail(WRITE, "an IndexedDB file call did not finish")),
    }
}

/// The app's IndexedDB files. The data directory is read when the call is
/// made, on the engine thread; the disk work runs on a blocking thread.
#[module]
pub struct IdbFiles;

#[module]
impl IdbFiles {
    /// The frames of database `name` after `offset` when the file is still
    /// `file` (kind 0), or all of them (kind 1). See [`read_at`] for the
    /// answer's bytes. A database without a file answers kind 1, id 0.
    pub fn read(name: String, file: String, offset: f64) -> Result<Later<Vec<u8>>, JsError> {
        let dir = root()?;
        let offset = offset_of(offset)?;
        Ok(Later::new(run(move || read_at(dir, &name, &file, offset))))
    }

    /// Appends one transaction's payload, synced before it resolves, to the
    /// file the caller last saw as `file` ending at `offset` (`""` and 0:
    /// none yet, and this makes it). Rejects with `ERR_IDB_STALE` when
    /// another writer changed it since.
    pub fn append(name: String, file: String, offset: f64, payload: Vec<u8>) -> Result<Later<IdbPosition>, JsError> {
        let dir = root()?;
        let offset = offset_of(offset)?;
        Ok(Later::new(run(move || append_at(dir, &name, &file, offset, &payload))))
    }

    /// Replaces the file with one frame (a compaction), atomically, under
    /// the same check as `append`. The new file has a new id.
    pub fn replace(name: String, file: String, offset: f64, payload: Vec<u8>) -> Result<Later<IdbPosition>, JsError> {
        let dir = root()?;
        let offset = offset_of(offset)?;
        Ok(Later::new(run(move || replace_at(dir, &name, &file, offset, &payload))))
    }

    /// Removes database `name`'s file: `true` when there was one.
    pub fn remove(name: String) -> Result<Later<bool>, JsError> {
        let dir = root()?;
        Ok(Later::new(run(move || remove_at(dir, &name))))
    }

    /// The names of the databases that have a file, sorted.
    pub fn names() -> Result<Later<Vec<String>>, JsError> {
        let dir = root()?;
        Ok(Later::new(run(move || names_at(dir))))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("oc-idb-{tag}-{}-{}", std::process::id(), new_id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    /// The file of database "db": the hex of its name.
    const DB_FILE: &str = "6462.log";

    fn payloads(answer: &[u8]) -> Vec<Vec<u8>> {
        let mut out = Vec::new();
        let mut at = 17;
        while at < answer.len() {
            let len = u32::from_le_bytes(answer[at..at + 4].try_into().unwrap()) as usize;
            out.push(answer[at + 4..at + 4 + len].to_vec());
            at += 4 + len;
        }
        out
    }

    #[test]
    fn appended_frames_read_back_in_order_and_a_tail_read_gives_only_new_ones() {
        let dir = temp_dir("order");
        let first = append_at(dir.clone(), "db", "", 0, b"one").unwrap();
        let second = append_at(dir.clone(), "db", &first.file, first.end as u64, b"two").unwrap();
        assert!(first.durable && second.durable);
        let whole = read_at(dir.clone(), "db", "", 0).unwrap();
        assert_eq!(whole[0], 1);
        assert_eq!(payloads(&whole), vec![b"one".to_vec(), b"two".to_vec()]);
        let tail = read_at(dir.clone(), "db", &first.file, first.end as u64).unwrap();
        assert_eq!(tail[0], 0);
        assert_eq!(payloads(&tail), vec![b"two".to_vec()]);
        assert_eq!(u64::from_le_bytes(tail[9..17].try_into().unwrap()), second.end as u64);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_write_against_a_file_another_writer_changed_is_stale() {
        let dir = temp_dir("stale");
        let first = append_at(dir.clone(), "db", "", 0, b"one").unwrap();
        append_at(dir.clone(), "db", &first.file, first.end as u64, b"two").unwrap();
        let error = append_at(dir.clone(), "db", &first.file, first.end as u64, b"three").unwrap_err();
        assert_eq!(error.code(), Some(STALE));
        let error = append_at(dir.clone(), "db", "", 0, b"fresh").unwrap_err();
        assert_eq!(error.code(), Some(STALE));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_torn_last_frame_is_dropped_and_the_ones_before_stay() {
        let dir = temp_dir("torn");
        let first = append_at(dir.clone(), "db", "", 0, b"kept").unwrap();
        let path = dir.join(DB_FILE);
        let mut file = OpenOptions::new().append(true).open(&path).unwrap();
        file.write_all(&[9, 0, 0, 0, 1, 2, 3]).unwrap();
        drop(file);
        let whole = read_at(dir.clone(), "db", "", 0).unwrap();
        assert_eq!(payloads(&whole), vec![b"kept".to_vec()]);
        assert_eq!(fs::metadata(&path).unwrap().len(), first.end as u64);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn replace_compacts_into_a_new_file_and_remove_forgets_it() {
        let dir = temp_dir("replace");
        let first = append_at(dir.clone(), "db", "", 0, b"one").unwrap();
        let replaced = replace_at(dir.clone(), "db", &first.file, first.end as u64, b"snapshot").unwrap();
        assert_ne!(replaced.file, first.file);
        assert_eq!(payloads(&read_at(dir.clone(), "db", "", 0).unwrap()), vec![b"snapshot".to_vec()]);
        assert_eq!(names_at(dir.clone()).unwrap(), vec!["db".to_owned()]);
        assert!(remove_at(dir.clone(), "db").unwrap());
        assert!(!remove_at(dir.clone(), "db").unwrap());
        assert_eq!(read_at(dir.clone(), "db", "", 0).unwrap()[1..9], [0u8; 8]);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn names_round_trip_through_file_names() {
        assert_eq!(name_of(&file_name("openchamber-transcripts").unwrap()).as_deref(), Some("openchamber-transcripts"));
        assert!(file_name(&"x".repeat(MAX_NAME + 1)).is_err());
    }
}
