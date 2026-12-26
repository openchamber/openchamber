//! Files the operating system hands the app: a drop's paths or promised
//! contents, and files copied in a file manager and pasted, are read here,
//! once, and the prompt or the file tree sends those owned bytes. TSX never
//! gets a function that reads a path it names: only the platform's own drop
//! event reaches [`read_paths`], and a paste reads only the files the
//! engine saw that paste carry and the system clipboard still lists
//! ([`PastedFiles::read`]).

use std::cell::RefCell;
use std::fs;
use std::io::Read;
use std::sync::atomic::{AtomicU64, Ordering};

use nsh_core::element::{FileDragEvent as PlatformDrag, FileDropEvent as PlatformDrop};
use nsh_core::prelude::*;
use nsh_core::picker::PickedStatus;

/// What a zone reads when it names no limit (the composer's attachments).
const MAX_DROP_BYTES: u64 = 20 * 1024 * 1024;
/// The most a zone reads in one drop, whatever it asks for: the engine's own
/// ceiling for a web drop and for the file picker.
const MAX_ANY_DROP_BYTES: u64 = 512 * 1024 * 1024;
/// The last background read's id: unique while the app runs.
static LAST_READ: AtomicU64 = AtomicU64::new(0);

/// A drop whose files nobody has read yet ([`DroppedReads`]).
struct HeldDrop {
    dropped: DroppedFiles,
    uris: Vec<String>,
    limit: u64,
}

/// Drops the app never asked for do not pile up: only the latest are kept.
const MAX_HELD_DROPS: usize = 8;

thread_local! {
    static HELD_DROPS: RefCell<Vec<HeldDrop>> = const { RefCell::new(Vec::new()) };
}

/// One file read from a drop.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct DroppedFile {
    /// Its name, without a directory.
    pub filename: String,
    /// Its media type, by its name when the drop gave none.
    pub mime: String,
    /// Its size in bytes.
    pub size: f64,
    /// The bytes the app now owns.
    pub bytes: Vec<u8>,
}

/// What one drop carried.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct DroppedFiles {
    /// The readable files, in the drop's order.
    pub items: Vec<DroppedFile>,
    /// Files the drop named that could not be read, folders included.
    pub rejected: Vec<String>,
    /// The folders among `rejected`: a drop reads no folder, and a caller
    /// that skips folders quietly (as the file tree does) tells them apart.
    pub folders: Vec<String>,
    /// The files among `rejected` that are larger than the limit, so a
    /// caller can say so instead of "could not be read".
    pub too_large: Vec<String>,
    /// The id `Reading` announced; 0 for a drop read in the handler.
    pub id: f64,
}

/// The events of a [`FileDropZone`].
#[derive(Debug, Clone, PartialEq, Event)]
pub enum FileDropEvent {
    /// Files were dropped and their read started: in the background
    /// (`read_in_background`), or by the browser, which always reads after
    /// the drop. Their `Files` comes later with the same `id`.
    #[args(id)]
    Reading(f64),
    /// A drop's readable files and the ones it refused.
    #[args(files)]
    Files(DroppedFiles),
}

/// The props of [`FileDropZone`].
#[derive(Debug, Clone, PartialEq, Props)]
pub struct FileDropZoneProps {
    /// The content over which drops are taken.
    pub children: Prop<Children>,
    /// The most bytes one dropped file may have; a file past it lands in
    /// `rejected`. 20 MiB by default, at most 512 MiB.
    #[prop(default = MAX_DROP_BYTES as f64)]
    pub max_bytes: Prop<f64>,
    /// While true a drop is refused before anything is read: the zone
    /// emits an empty result, so the app can clear its drop target.
    #[prop(default)]
    pub disabled: Prop<bool>,
    /// Read the drop's paths on the runtime's blocking threads and emit
    /// once they are read, instead of in the drop handler. Off by default:
    /// the composer's attachment draft relies on a drop landing at once.
    #[prop(default)]
    pub read_in_background: Prop<bool>,
    /// With `read_in_background`: the zone only reports `Reading`, and the
    /// app reads the files with [`DroppedReads::read`]. Such a read goes on
    /// when the zone is unmounted; the zone's own read ends with it.
    #[prop(default)]
    pub hold_read: Prop<bool>,
}

/// Takes file drops over its content and reads their bytes before TSX sees
/// them. Only the platform's own drop event reaches [`read_paths`]: the app
/// never hands it a path to read. A disabled zone reads nothing. The
/// contents a drop already carries are copied in the handler. With
/// `read_in_background` the paths are read on the runtime's blocking threads
/// and the result is emitted back on the engine thread once they are read
/// (as `nsh-base`'s eye dropper emits after its task); without it they are
/// read in the handler.
#[component]
pub fn FileDropZone(props: FileDropZoneProps, cx: Scope<FileDropEvent>) -> impl IntoElement {
    let max_bytes = props.max_bytes;
    let disabled = props.disabled;
    let in_background = props.read_in_background;
    let hold_read = props.hold_read;
    view()
        .on_file_drag_enter(move |event: &PlatformDrag| {
            if event.reading != 0 {
                cx.emit(FileDropEvent::Reading(f64::from(event.reading)));
            }
        })
        .on_file_drop(move |event: &PlatformDrop| {
            if disabled.get() {
                cx.emit(FileDropEvent::Files(DroppedFiles { id: f64::from(event.reading), ..DroppedFiles::default() }));
                return;
            }
            let limit = limit(max_bytes.get());
            let mut dropped = read_owned(event, limit);
            dropped.id = f64::from(event.reading);
            if event.uris.is_empty() || !in_background.get() {
                merge(&mut dropped, read_paths(&event.uris, limit));
                cx.emit(FileDropEvent::Files(dropped));
                return;
            }
            let id = (LAST_READ.fetch_add(1, Ordering::Relaxed) + 1) as f64;
            dropped.id = id;
            let uris = event.uris.clone();
            if hold_read.get() {
                hold(HeldDrop { dropped, uris, limit });
                cx.emit(FileDropEvent::Reading(id));
                return;
            }
            cx.emit(FileDropEvent::Reading(id));
            spawn(async move {
                merge(&mut dropped, read_paths_off_thread(uris, limit).await);
                cx.emit(FileDropEvent::Files(dropped));
            });
        })
        .child(props.children)
}

#[cfg(not(target_arch = "wasm32"))]
async fn read_paths_off_thread(uris: Vec<String>, limit: u64) -> DroppedFiles {
    let names: Vec<String> = uris.iter().map(|uri| file_url_path(uri).map_or_else(|| uri.clone(), |path| name_of(&path))).collect();
    // A read that panicked refuses the files it was given.
    blocking(move || read_paths(&uris, limit)).await.unwrap_or_else(|_| DroppedFiles { rejected: names, ..DroppedFiles::default() })
}

/// A page has no threads, and its drops carry contents, not paths.
#[cfg(target_arch = "wasm32")]
async fn read_paths_off_thread(uris: Vec<String>, limit: u64) -> DroppedFiles {
    read_paths(&uris, limit)
}

fn hold(drop: HeldDrop) {
    HELD_DROPS.with_borrow_mut(|held| {
        if held.len() == MAX_HELD_DROPS {
            held.remove(0);
        }
        held.push(drop);
    });
}

fn take_held(id: f64) -> Option<HeldDrop> {
    HELD_DROPS.with_borrow_mut(|held| {
        let at = held.iter().position(|drop| drop.dropped.id == id)?;
        Some(held.remove(at))
    })
}

/// Reads of files dropped on a [`FileDropZone`] with `hold_read`.
#[module]
pub struct DroppedReads;

#[module]
impl DroppedReads {
    /// The files of the drop `Reading` announced as `id`, read on the
    /// runtime's blocking threads. The caller waits for them, not the zone,
    /// so they arrive although the zone is gone. Each drop is read once;
    /// `None` for an id no zone holds.
    pub async fn read(id: f64) -> Option<DroppedFiles> {
        let HeldDrop { mut dropped, uris, limit } = take_held(id)?;
        merge(&mut dropped, read_paths_off_thread(uris, limit).await);
        Some(dropped)
    }
}

fn merge(dropped: &mut DroppedFiles, read: DroppedFiles) {
    dropped.items.extend(read.items);
    dropped.rejected.extend(read.rejected);
    dropped.folders.extend(read.folders);
    dropped.too_large.extend(read.too_large);
}

/// Files copied in a file manager and pasted into an input. An input's
/// paste event gives them only as `file:` URLs, which TSX cannot read.
#[module]
pub struct PastedFiles;

#[module]
impl PastedFiles {
    /// Reads the files of one paste: `uris` is the paste event's list. Only
    /// those the engine saw the user's last paste carry, a few seconds ago
    /// at most and not read since (`nsh_core::paste_grant`, from
    /// `patches/nsh-paste-file-grant.patch`), and that the system clipboard
    /// still lists, are read: a list TSX made up, a read without a paste, a
    /// second read of one paste, or a clipboard that changed since the
    /// paste reads nothing it names. Each file up to `max_bytes` (20 MiB
    /// when it names none, at most 512 MiB), folders and special files
    /// refused, as a drop's. Read on the runtime's blocking threads. `None`
    /// on an engine without the patch (the `paste-grant` feature off) and
    /// when the clipboard lists no files at all: the platform gives none (a
    /// page, iOS, Android) or the app may not read the clipboard.
    pub async fn read(uris: Vec<String>, max_bytes: f64) -> Option<DroppedFiles> {
        // Taken before anything is awaited: the grant is this paste's alone.
        let granted = granted_by_paste(&uris)?;
        let on_clipboard = clipboard_files().await;
        if on_clipboard.is_empty() {
            return None;
        }
        let (copied, refused) = copied_in_paste(&uris, &granted, &on_clipboard);
        let mut read = read_paths_off_thread(copied, limit(max_bytes)).await;
        read.rejected.extend(refused);
        Some(read)
    }
}

/// Of `uris`, the ones the user's last paste carried, consuming that paste's
/// grant; `None` on an engine that records no grant.
#[cfg(feature = "paste-grant")]
fn granted_by_paste(uris: &[String]) -> Option<Vec<String>> {
    Some(nsh_core::paste_grant::take_pasted_files(uris))
}

/// Without the engine patch nothing ties a list to a real paste, so
/// nothing is read.
#[cfg(not(feature = "paste-grant"))]
fn granted_by_paste(_uris: &[String]) -> Option<Vec<String>> {
    None
}

/// Splits a paste event's `uris` into the clipboard's own URLs for those the
/// paste's grant holds and the clipboard lists (matched by decoded path,
/// each once, in the paste's order) and the names of the rest, which are
/// refused unread.
fn copied_in_paste(uris: &[String], granted: &[String], on_clipboard: &[String]) -> (Vec<String>, Vec<String>) {
    let mut copied: Vec<String> = Vec::new();
    let mut refused = Vec::new();
    for uri in uris {
        let path = file_url_path(uri);
        let listed = path
            .as_ref()
            .filter(|_| granted.contains(uri))
            .and_then(|path| on_clipboard.iter().find(|entry| file_url_path(entry).as_ref() == Some(path)));
        match listed {
            Some(entry) => {
                if !copied.contains(entry) {
                    copied.push(entry.clone());
                }
            }
            None => refused.push(path.map_or_else(|| uri.clone(), |path| name_of(&path))),
        }
    }
    (copied, refused)
}

fn name_of(path: &str) -> String {
    safe_name(path.rsplit('/').next().unwrap_or(path))
}

fn limit(max_bytes: f64) -> u64 {
    if max_bytes.is_finite() && max_bytes >= 1.0 {
        (max_bytes as u64).min(MAX_ANY_DROP_BYTES)
    } else {
        MAX_DROP_BYTES
    }
}

/// The contents the drop carries (the web, promised files): in memory
/// already, so the handler copies them.
fn read_owned(event: &PlatformDrop, limit: u64) -> DroppedFiles {
    let mut items = Vec::new();
    let mut rejected = Vec::new();
    let mut too_large = Vec::new();
    for file in &event.files {
        let name = safe_name(&file.name);
        let mime = if file.mime.is_empty() { mime_of(&name) } else { file.mime.clone() };
        let large = file.status == PickedStatus::TooLarge || file.data.bytes().len() as u64 > limit;
        if large {
            too_large.push(name.clone());
        }
        if large || file.status != PickedStatus::Read {
            rejected.push(name);
            continue;
        }
        let bytes = file.data.bytes().to_vec();
        items.push(DroppedFile { filename: name, mime, size: bytes.len() as f64, bytes });
    }
    DroppedFiles { items, rejected, too_large, ..DroppedFiles::default() }
}

/// The drop's `file:` URLs, read from disk: blocking, so off the engine
/// thread. Each file up to `limit`; folders are named, not read.
fn read_paths(uris: &[String], limit: u64) -> DroppedFiles {
    let mut items = Vec::new();
    let mut rejected = Vec::new();
    let mut folders = Vec::new();
    let mut too_large = Vec::new();
    for uri in uris {
        let Some(path) = file_url_path(uri) else {
            rejected.push(uri.clone());
            continue;
        };
        let name = name_of(&path);
        match fs::metadata(&path) {
            Ok(metadata) if metadata.is_file() && metadata.len() <= limit => match read_at_most(&path, limit) {
                // The file may have grown between the two calls.
                Some(bytes) if bytes.len() as u64 <= limit => {
                    items.push(DroppedFile { mime: mime_of(&name), filename: name, size: bytes.len() as f64, bytes });
                }
                Some(_) => {
                    too_large.push(name.clone());
                    rejected.push(name);
                }
                None => rejected.push(name),
            },
            Ok(metadata) if metadata.is_file() => {
                too_large.push(name.clone());
                rejected.push(name);
            }
            Ok(metadata) if metadata.is_dir() => {
                folders.push(name.clone());
                rejected.push(name);
            }
            _ => rejected.push(name),
        }
    }
    DroppedFiles { items, rejected, folders, too_large, id: 0.0 }
}

/// Reads `path`, stopping one byte past `limit` so a file that grew is
/// refused without being read whole.
fn read_at_most(path: &str, limit: u64) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    fs::File::open(path).ok()?.take(limit.saturating_add(1)).read_to_end(&mut bytes).ok()?;
    Some(bytes)
}

/// A path from a `file:` URL, its escapes decoded. A URL naming a host
/// other than `localhost` is a network share: on Windows its UNC path
/// (`file://server/share/a.txt` is `\\server\share\a.txt`), elsewhere
/// `None`, since reading its path on this machine would read another file.
pub(crate) fn file_url_path(uri: &str) -> Option<String> {
    let rest = uri.strip_prefix("file://")?;
    let (host, path) = match rest.find('/') {
        Some(at) => (&rest[..at], &rest[at..]),
        None => (rest, "/"),
    };
    if !host.is_empty() && !host.eq_ignore_ascii_case("localhost") {
        return unc_path(&percent_decode(host), &percent_decode(path));
    }
    let path = percent_decode(path);
    if path.len() > 2 && path.as_bytes()[0] == b'/' && path.as_bytes()[2] == b':' {
        Some(path[1..].to_owned())
    } else {
        Some(path)
    }
}

#[cfg(windows)]
fn unc_path(host: &str, path: &str) -> Option<String> {
    let share = path.trim_start_matches('/');
    if host.contains(['/', '\\']) || share.is_empty() {
        return None;
    }
    Some(format!("\\\\{host}\\{}", share.replace('/', "\\")))
}

#[cfg(not(windows))]
fn unc_path(_host: &str, _path: &str) -> Option<String> {
    None
}

pub(crate) fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] == b'%' && at + 2 < bytes.len()
            && let (Some(high), Some(low)) = (hex(bytes[at + 1]), hex(bytes[at + 2]))
        {
            out.push(high << 4 | low);
            at += 3;
            continue;
        }
        out.push(bytes[at]);
        at += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

/// A name safe to show and to put in a server path.
pub(crate) fn safe_name(name: &str) -> String {
    let base = name.replace('\\', "/").rsplit('/').next().unwrap_or("attachment").to_owned();
    let base: String = base.chars().map(|c| if "<>:\"|?*".contains(c) { '_' } else { c }).collect();
    if base.is_empty() || base == "." || base == ".." { "attachment".to_owned() } else { base }
}

fn mime_of(name: &str) -> String {
    let extension = name.rsplit_once('.').map_or_else(String::new, |(_, extension)| extension.to_ascii_lowercase());
    match extension.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "heic" => "image/heic",
        "pdf" => "application/pdf",
        "txt" => "text/plain",
        "md" => "text/markdown",
        "json" => "application/json",
        "ts" | "tsx" => "text/plain",
        _ => "application/octet-stream",
    }
    .to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_held_drop_is_taken_once_and_old_ones_go() {
        for id in 1..=9 {
            hold(HeldDrop { dropped: DroppedFiles { id: f64::from(id), ..DroppedFiles::default() }, uris: Vec::new(), limit: 1 });
        }
        assert!(take_held(1.0).is_none());
        assert_eq!(take_held(9.0).map(|drop| drop.dropped.id), Some(9.0));
        assert!(take_held(9.0).is_none());
        HELD_DROPS.with_borrow_mut(Vec::clear);
    }

    #[test]
    fn a_dropped_path_is_read_into_owned_bytes() {
        let path = std::env::temp_dir().join(format!("nsh-drop-{}.png", std::process::id()));
        fs::write(&path, [137, 80, 78, 71, 1, 2, 3]).unwrap();
        let mut event = PlatformDrop::default();
        event.uris = vec![format!("file://{}", path.display())];
        let dropped = read_paths(&event.uris, MAX_DROP_BYTES);
        fs::remove_file(&path).unwrap();
        assert_eq!(dropped.rejected, Vec::<String>::new());
        assert_eq!(dropped.items.len(), 1);
        assert_eq!(dropped.items[0].filename, path.file_name().unwrap().to_string_lossy());
        assert_eq!(dropped.items[0].mime, "image/png");
        assert_eq!(dropped.items[0].bytes, [137, 80, 78, 71, 1, 2, 3]);
    }

    #[test]
    fn a_dropped_file_over_the_limit_is_named_as_too_large() {
        let mut event = PlatformDrop::default();
        for (name, status) in [("huge.zip", PickedStatus::TooLarge), ("fine.txt", PickedStatus::Read)] {
            let mut file = nsh_core::picker::PickedFile::default();
            file.name = name.to_owned();
            file.status = status;
            event.files.push(file);
        }
        let dropped = read_owned(&event, 10);
        assert_eq!(dropped.too_large, ["huge.zip"]);
        assert_eq!(dropped.rejected, ["huge.zip"]);
        assert_eq!(dropped.items.len(), 1);
    }

    #[test]
    fn a_missing_path_is_rejected_and_names_stay_portable() {
        let mut event = PlatformDrop::default();
        event.uris = vec!["file:///no/such/a%20b.png".into()];
        let dropped = read_paths(&event.uris, MAX_DROP_BYTES);
        assert!(dropped.items.is_empty());
        assert_eq!(dropped.rejected, ["a b.png"]);
        assert!(dropped.folders.is_empty());
        assert_eq!(safe_name("../a\\b:c.zip"), "b_c.zip");
    }

    #[test]
    fn a_folder_is_named_apart_and_the_limit_is_per_file() {
        let dir = std::env::temp_dir().join(format!("nsh-drop-dir-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let a = dir.join("a.txt");
        let b = dir.join("b.txt");
        let c = dir.join("c.txt");
        fs::write(&a, [1; 6]).unwrap();
        fs::write(&b, [2; 12]).unwrap();
        fs::write(&c, [3; 6]).unwrap();
        let mut event = PlatformDrop::default();
        event.uris = [&dir, &a, &b, &c].iter().map(|path| format!("file://{}", path.display())).collect();
        let dropped = read_paths(&event.uris, 10);
        fs::remove_dir_all(&dir).unwrap();
        let name = dir.file_name().unwrap().to_string_lossy().into_owned();
        assert_eq!(dropped.folders, [name.clone()]);
        assert_eq!(dropped.rejected, [name, "b.txt".to_owned()]);
        assert_eq!(dropped.too_large, ["b.txt"]);
        // 6 + 6 bytes pass a 10-byte limit: it holds for each file, not the drop.
        let read: Vec<_> = dropped.items.iter().map(|item| item.filename.as_str()).collect();
        assert_eq!(read, ["a.txt", "c.txt"]);
    }

    #[test]
    fn a_file_url_with_a_host_is_a_share_never_a_local_path() {
        assert_eq!(file_url_path("file://localhost/tmp/a.txt").as_deref(), Some("/tmp/a.txt"));
        assert_eq!(file_url_path("file:///tmp/a%20b.txt").as_deref(), Some("/tmp/a b.txt"));
        #[cfg(windows)]
        {
            assert_eq!(file_url_path("file://server/share/a%20b.txt").as_deref(), Some(r"\\server\share\a b.txt"));
            assert_eq!(file_url_path("file:///C:/a.txt").as_deref(), Some("C:/a.txt"));
            assert_eq!(file_url_path("file://server").as_deref(), None);
        }
        #[cfg(not(windows))]
        {
            assert_eq!(file_url_path("file://server/tmp/a.txt"), None);
            // A drop or paste of such a URL is refused unread, not read at /tmp/a.txt.
            let dropped = read_paths(&["file://server/tmp/a.txt".to_owned()], MAX_DROP_BYTES);
            assert!(dropped.items.is_empty());
            assert_eq!(dropped.rejected, ["file://server/tmp/a.txt"]);
        }
    }

    #[test]
    fn a_zone_limit_is_clamped_to_the_engine_ceiling() {
        assert_eq!(limit(0.0), MAX_DROP_BYTES);
        assert_eq!(limit(f64::NAN), MAX_DROP_BYTES);
        assert_eq!(limit(1e12), MAX_ANY_DROP_BYTES);
        assert_eq!(limit(1024.0), 1024);
    }

    #[test]
    fn a_file_that_grew_past_the_limit_is_read_only_one_byte_past_it() {
        let path = std::env::temp_dir().join(format!("nsh-drop-grew-{}.bin", std::process::id()));
        fs::write(&path, [7; 12]).unwrap();
        let bytes = read_at_most(&path.to_string_lossy(), 5);
        fs::remove_file(&path).unwrap();
        assert_eq!(bytes.map(|bytes| bytes.len()), Some(6));
    }

    fn url(path: &std::path::Path) -> String {
        format!("file://{}", path.display())
    }

    /// What [`PastedFiles::read`] gives once the paste's grant held
    /// `granted` and the clipboard listed `on_clipboard`.
    fn read_granted(uris: &[String], granted: &[String], on_clipboard: &[String], limit: u64) -> DroppedFiles {
        let (copied, refused) = copied_in_paste(uris, granted, on_clipboard);
        let mut read = read_paths(&copied, limit);
        read.rejected.extend(refused);
        read
    }

    /// The same for a paste whose grant holds every URL it lists.
    fn read_pasted(uris: &[String], on_clipboard: &[String], limit: u64) -> DroppedFiles {
        let (copied, refused) = copied_in_paste(uris, uris, on_clipboard);
        let mut read = read_paths(&copied, limit);
        read.rejected.extend(refused);
        read
    }

    #[test]
    fn a_paste_reads_only_the_files_the_clipboard_lists() {
        let dir = std::env::temp_dir().join(format!("nsh-paste-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let a = dir.join("a b.txt");
        let b = dir.join("b.txt");
        fs::write(&a, [1; 4]).unwrap();
        fs::write(&b, [2; 4]).unwrap();
        // The clipboard escapes the space; the paste event may not.
        let on_clipboard = vec![format!("file://{}/a%20b.txt", dir.display()), url(&b)];
        let pasted = read_pasted(&[url(&a), url(&b), url(&a)], &on_clipboard, MAX_DROP_BYTES);
        fs::remove_dir_all(&dir).unwrap();
        let read: Vec<_> = pasted.items.iter().map(|item| item.filename.as_str()).collect();
        assert_eq!(read, ["a b.txt", "b.txt"], "each listed file once, in the paste's order");
        assert!(pasted.rejected.is_empty());
    }

    #[test]
    fn a_path_the_clipboard_does_not_list_is_never_read() {
        let dir = std::env::temp_dir().join(format!("nsh-paste-forged-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let copied = dir.join("copied.txt");
        let secret = dir.join("secret.txt");
        fs::write(&copied, [1; 4]).unwrap();
        fs::write(&secret, [2; 4]).unwrap();
        // A list TSX made up: a readable file the clipboard never held,
        // a non-file URL, and the same file by a path that only resolves to it.
        let forged = [url(&secret), "https://example.com/x".to_owned(), format!("file://{}/../{}/secret.txt", dir.display(), dir.file_name().unwrap().to_string_lossy())];
        let pasted = read_pasted(&forged, &[url(&copied)], MAX_DROP_BYTES);
        let (to_read, _) = copied_in_paste(&forged, &forged, &[url(&copied)]);
        fs::remove_dir_all(&dir).unwrap();
        assert!(pasted.items.is_empty());
        assert!(to_read.is_empty());
        assert_eq!(pasted.rejected, ["secret.txt", "https://example.com/x", "secret.txt"]);
    }

    #[test]
    fn a_copied_file_no_paste_carried_is_never_read() {
        let dir = std::env::temp_dir().join(format!("nsh-paste-ungranted-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let pasted_file = dir.join("pasted.txt");
        let copied = dir.join("copied.txt");
        fs::write(&pasted_file, [1; 4]).unwrap();
        fs::write(&copied, [2; 4]).unwrap();
        // On the clipboard, but the paste's grant does not hold it: a read
        // without a paste, or with a URL the paste did not carry.
        let on_clipboard = [url(&pasted_file), url(&copied)];
        let read = read_granted(&[url(&copied), url(&pasted_file)], &[url(&pasted_file)], &on_clipboard, MAX_DROP_BYTES);
        let without_paste = read_granted(&[url(&copied)], &[], &on_clipboard, MAX_DROP_BYTES);
        fs::remove_dir_all(&dir).unwrap();
        let names: Vec<_> = read.items.iter().map(|item| item.filename.as_str()).collect();
        assert_eq!(names, ["pasted.txt"]);
        assert_eq!(read.rejected, ["copied.txt"]);
        assert!(without_paste.items.is_empty());
        assert_eq!(without_paste.rejected, ["copied.txt"]);
    }

    #[cfg(not(feature = "paste-grant"))]
    #[test]
    fn without_the_engine_grant_a_paste_reads_nothing() {
        assert_eq!(granted_by_paste(&["file:///tmp/a.txt".to_owned()]), None);
    }

    #[test]
    fn a_clipboard_that_changed_since_the_paste_reads_nothing() {
        let dir = std::env::temp_dir().join(format!("nsh-paste-stale-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let pasted_file = dir.join("pasted.txt");
        let copied_later = dir.join("later.txt");
        fs::write(&pasted_file, [1; 4]).unwrap();
        fs::write(&copied_later, [2; 4]).unwrap();
        let pasted = read_pasted(&[url(&pasted_file)], &[url(&copied_later)], MAX_DROP_BYTES);
        fs::remove_dir_all(&dir).unwrap();
        assert!(pasted.items.is_empty(), "neither the pasted file nor the one copied after it");
        assert_eq!(pasted.rejected, ["pasted.txt"]);
    }

    #[test]
    fn a_paste_keeps_a_drops_limits_and_refuses_folders() {
        let dir = std::env::temp_dir().join(format!("nsh-paste-limits-{}", std::process::id()));
        let folder = dir.join("folder");
        fs::create_dir_all(&folder).unwrap();
        let small = dir.join("small.txt");
        let large = dir.join("large.bin");
        fs::write(&small, [1; 6]).unwrap();
        fs::write(&large, [2; 12]).unwrap();
        let uris = [url(&folder), url(&small), url(&large)];
        let pasted = read_pasted(&uris, &uris, 10);
        fs::remove_dir_all(&dir).unwrap();
        let read: Vec<_> = pasted.items.iter().map(|item| item.filename.as_str()).collect();
        assert_eq!(read, ["small.txt"]);
        assert_eq!(pasted.folders, ["folder"]);
        assert_eq!(pasted.too_large, ["large.bin"]);
        assert_eq!(pasted.rejected, ["folder", "large.bin"]);
    }

    #[cfg(unix)]
    #[test]
    fn a_pasted_link_to_a_folder_or_special_file_is_refused() {
        let dir = std::env::temp_dir().join(format!("nsh-paste-links-{}", std::process::id()));
        fs::create_dir_all(dir.join("inner")).unwrap();
        let to_folder = dir.join("to-folder");
        let to_null = dir.join("to-null");
        std::os::unix::fs::symlink(dir.join("inner"), &to_folder).unwrap();
        std::os::unix::fs::symlink("/dev/null", &to_null).unwrap();
        let uris = [url(&to_folder), url(&to_null)];
        let pasted = read_pasted(&uris, &uris, MAX_DROP_BYTES);
        fs::remove_dir_all(&dir).unwrap();
        assert!(pasted.items.is_empty());
        assert_eq!(pasted.folders, ["to-folder"]);
        assert_eq!(pasted.rejected, ["to-folder", "to-null"]);
    }
}
