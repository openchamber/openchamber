//! The files a prompt carries: bytes go inline, a file the model cannot read
//! goes to the server's temporary directory and reaches it as a path note.

use std::io::Cursor;
use std::sync::Arc;

use nsh_core::prelude::*;
use opencode_kit::client::Server;
use opencode_kit::prompt::FileInput;

use crate::files::safe_name;

/// One file the composer attached.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PromptAttachment {
    /// The name shown in the message.
    pub filename: String,
    /// The media type the composer read.
    pub mime: String,
    /// Its size in bytes.
    pub size: f64,
    /// Its owned bytes.
    pub bytes: Vec<u8>,
}

/// What a media type reads as, the five names OpenCode's catalog uses.
fn modality(mime: &str) -> Option<&'static str> {
    let mime = mime.split(';').next().unwrap_or(mime).trim().to_ascii_lowercase();
    if mime.starts_with("image/") {
        Some("image")
    } else if mime.starts_with("audio/") {
        Some("audio")
    } else if mime.starts_with("video/") {
        Some("video")
    } else if mime == "application/pdf" {
        Some("pdf")
    } else if mime.starts_with("text/") {
        Some("text")
    } else {
        None
    }
}

fn deliverable(mime: &str) -> bool {
    matches!(
        mime.split(';').next().unwrap_or(mime).trim().to_ascii_lowercase().as_str(),
        "image/png" | "image/jpeg" | "image/gif" | "image/webp" | "application/pdf"
    )
}

/// Whether a file has to reach the model as a path note, as React's
/// `filesForModel` decides when the model's own input types are unknown.
fn needs_path(mime: &str) -> bool {
    match modality(mime) {
        None => true,
        Some("text") => false,
        Some(_) => !deliverable(mime),
    }
}

fn path_note(name: &str, path: &str) -> String {
    let target = path.replace('\\', "/");
    let link = if target.contains(|c: char| c.is_whitespace() || c == '(' || c == ')') {
        format!("<{target}>")
    } else {
        target
    };
    format!(
        "File saved on disk: [{name}]({link})\nThe model cannot read this attachment directly. Open the file with your tools if you need it.\n"
    )
}

pub(crate) fn files(server: &Server, directory: &str, attachments: Vec<PromptAttachment>) -> Result<Vec<FileInput>, String> {
    let mut files = Vec::with_capacity(attachments.len());
    for attachment in attachments {
        let name = safe_name(&attachment.filename);
        let bytes = attachment.bytes;
        if needs_path(&attachment.mime) {
            let path = server
                .upload(directory, &name, &mut Cursor::new(&bytes), bytes.len() as u64, &mut |_| true)
                .map_err(|error| format!("{}: {error:?}", attachment.filename))?;
            let note = path_note(&name, &path);
            files.push(FileInput::inline(&name, "text/plain", Arc::from(note.into_bytes())));
        } else {
            files.push(FileInput::inline(&name, &attachment.mime, Arc::from(bytes)));
        }
    }
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn images_and_text_go_inline_and_unreadable_files_need_a_path() {
        assert!(!needs_path("image/png"));
        assert!(!needs_path("text/markdown"));
        assert!(!needs_path("application/pdf"));
        assert!(needs_path("application/vnd.openxmlformats-officedocument.wordprocessingml.document"));
        assert!(needs_path("application/zip"));
        assert!(needs_path("application/octet-stream"));
        assert!(needs_path("audio/mp4"));
    }

    #[test]
    fn a_path_note_names_the_saved_file_and_where_it_is() {
        assert_eq!(
            path_note("a b.png", "/tmp/a b.png"),
            "File saved on disk: [a b.png](</tmp/a b.png>)\nThe model cannot read this attachment directly. Open the file with your tools if you need it.\n"
        );
        assert_eq!(safe_name("../a\\b:c.zip"), "b_c.zip");
    }
}
