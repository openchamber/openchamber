//! Files the operating system hands the app: a drop's paths or promised
//! contents are read here, once, and the prompt sends those owned bytes.

use std::fs;

use nsh_core::element::FileDropEvent as PlatformDrop;
use nsh_core::prelude::*;
use nsh_core::picker::PickedStatus;

const MAX_DROP_BYTES: u64 = 20 * 1024 * 1024;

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
    /// Files the drop named that could not be read.
    pub rejected: Vec<String>,
}

/// The events of a [`FileDropZone`].
#[derive(Debug, Clone, PartialEq, Event)]
pub enum FileDropEvent {
    /// A drop's readable files and the ones it refused.
    #[args(files)]
    Files(DroppedFiles),
}

/// The props of [`FileDropZone`].
#[derive(Debug, Clone, PartialEq, Props)]
pub struct FileDropZoneProps {
    /// The content over which drops are taken.
    pub children: Prop<Children>,
}

/// Takes file drops over its content and reads their bytes before TSX sees
/// them. Only the platform's own drop event reaches [`read`]: the app never
/// hands it a path to read.
#[component]
pub fn FileDropZone(props: FileDropZoneProps, cx: Scope<FileDropEvent>) -> impl IntoElement {
    view()
        .on_file_drop(move |event: &PlatformDrop| cx.emit(FileDropEvent::Files(read(event))))
        .child(props.children)
}

fn read(event: &PlatformDrop) -> DroppedFiles {
    let mut items = Vec::new();
    let mut rejected = Vec::new();
    for file in &event.files {
        let name = safe_name(&file.name);
        let mime = if file.mime.is_empty() { mime_of(&name) } else { file.mime.clone() };
        if file.status != PickedStatus::Read || file.data.bytes().len() as u64 > MAX_DROP_BYTES {
            rejected.push(name);
            continue;
        }
        let bytes = file.data.bytes().to_vec();
        items.push(DroppedFile { filename: name, mime, size: bytes.len() as f64, bytes });
    }
    for uri in &event.uris {
        let Some(path) = file_url_path(uri) else {
            rejected.push(uri.clone());
            continue;
        };
        let name = safe_name(path.rsplit('/').next().unwrap_or(&path));
        match fs::metadata(&path) {
            Ok(metadata) if metadata.is_file() && metadata.len() <= MAX_DROP_BYTES => match fs::read(&path) {
                Ok(bytes) => items.push(DroppedFile { mime: mime_of(&name), filename: name, size: bytes.len() as f64, bytes }),
                Err(_) => rejected.push(name),
            },
            _ => rejected.push(name),
        }
    }
    DroppedFiles { items, rejected }
}

/// A path from a `file:` URL, its escapes decoded.
pub(crate) fn file_url_path(uri: &str) -> Option<String> {
    let rest = uri.strip_prefix("file://")?;
    let path = if rest.starts_with('/') {
        rest.to_owned()
    } else {
        let tail = rest.split_once('/').map_or("", |(_, tail)| tail);
        format!("/{tail}")
    };
    let path = percent_decode(&path);
    if path.len() > 2 && path.as_bytes()[0] == b'/' && path.as_bytes()[2] == b':' {
        Some(path[1..].to_owned())
    } else {
        Some(path)
    }
}

fn percent_decode(value: &str) -> String {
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
    fn a_dropped_path_is_read_into_owned_bytes() {
        let path = std::env::temp_dir().join(format!("nsh-drop-{}.png", std::process::id()));
        fs::write(&path, [137, 80, 78, 71, 1, 2, 3]).unwrap();
        let mut event = PlatformDrop::default();
        event.uris = vec![format!("file://{}", path.display())];
        let dropped = read(&event);
        fs::remove_file(&path).unwrap();
        assert_eq!(dropped.rejected, Vec::<String>::new());
        assert_eq!(dropped.items.len(), 1);
        assert_eq!(dropped.items[0].filename, path.file_name().unwrap().to_string_lossy());
        assert_eq!(dropped.items[0].mime, "image/png");
        assert_eq!(dropped.items[0].bytes, [137, 80, 78, 71, 1, 2, 3]);
    }

    #[test]
    fn a_missing_path_is_rejected_and_names_stay_portable() {
        let mut event = PlatformDrop::default();
        event.uris = vec!["file:///no/such/a%20b.png".into()];
        let dropped = read(&event);
        assert!(dropped.items.is_empty());
        assert_eq!(dropped.rejected, ["a b.png"]);
        assert_eq!(safe_name("../a\\b:c.zip"), "b_c.zip");
    }
}
