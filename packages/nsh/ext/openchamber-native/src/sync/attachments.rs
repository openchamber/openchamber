//! The files a prompt carries: bytes go inline, a file the model cannot read
//! goes to the server's temporary directory and reaches it as a path note.

#[cfg(not(target_arch = "wasm32"))]
use std::io::Read;
use std::sync::Arc;
use std::time::Duration;

use nsh_core::prelude::*;
use opencode_kit::client::{Server, message_id};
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
    /// The original OpenCode file URI when restoring a prompt from history.
    pub restored_url: Option<String>,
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
        mime.split(';')
            .next()
            .unwrap_or(mime)
            .trim()
            .to_ascii_lowercase()
            .as_str(),
        "image/png" | "image/jpeg" | "image/gif" | "image/webp" | "application/pdf"
    )
}

/// Whether any of `attachments` is stored beside the session, which takes its folder.
pub(super) fn need_folder(attachments: &[PromptAttachment]) -> bool {
    attachments.iter().any(|attachment| attachment.restored_url.is_none() && needs_path(&attachment.mime))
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

pub(crate) async fn files(
    server: &Server,
    directory: &str,
    attachments: Vec<PromptAttachment>,
) -> Result<Vec<FileInput>, String> {
    let mut files = Vec::with_capacity(attachments.len());
    for attachment in attachments {
        let name = safe_name(&attachment.filename);
        if let Some(uri) = attachment.restored_url {
            if !(uri.starts_with("data:") || uri.starts_with("file:") || uri.starts_with("media:")) {
                return Err(format!("{name}: unsupported attachment URI"));
            }
            files.push(FileInput {
                uri,
                name: attachment.filename,
                mime: Some(attachment.mime),
                ..FileInput::default()
            });
            continue;
        }
        let bytes = attachment.bytes;
        if needs_path(&attachment.mime) {
            let scope = upload_scope(directory)?;
            let path = upload(server.clone(), scope, name.clone(), bytes, Duration::from_secs(30))
                .await
                .map_err(|error| format!("{name}: {error}"))?;
            let note = path_note(&name, &path);
            files.push(FileInput::inline(&name, "text/plain", Arc::from(note.into_bytes())));
        } else {
            files.push(FileInput::inline(&name, &attachment.mime, Arc::from(bytes)));
        }
    }
    Ok(files)
}

fn upload_scope(directory: &str) -> Result<String, String> {
    if directory.is_empty() {
        return Err("Missing upload directory".into());
    }
    Ok(super::location_query(directory))
}

fn write_url(server: &Server, info: &serde_json::Value, scope: &str, name: &str) -> Result<String, String> {
    let tmp = info["paths"]["tmp"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or("Missing server temporary directory")?;
    let target = format!("{}/uploads/{}/{name}", tmp.trim_end_matches(['/', '\\']), message_id());
    Ok(format!(
        "{}/api/experimental/fs/write?{scope}&path={}",
        server.base,
        super::encode(&target)
    ))
}

fn receipt_path(receipt: serde_json::Value) -> Result<String, String> {
    receipt["data"]["path"]
        .as_str()
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .ok_or_else(|| "Missing upload path".into())
}

#[cfg(not(target_arch = "wasm32"))]
async fn upload(
    server: Server,
    scope: String,
    name: String,
    bytes: Vec<u8>,
    timeout: Duration,
) -> Result<String, String> {
    super::off_thread(move || upload_native(&server, &scope, &name, &bytes, timeout)).await?
}

#[cfg(not(target_arch = "wasm32"))]
fn upload_native(server: &Server, scope: &str, name: &str, bytes: &[u8], timeout: Duration) -> Result<String, String> {
    let started = nsh_core::time::Instant::now();
    let info = server
        .get_within(&format!("/api/info?{scope}"), timeout)
        .map_err(|e| e.to_string())?;
    let url = write_url(server, &info, scope, name)?;
    let config = net_trust::agent_config_for(&server.base).max_redirects(0);
    let config = if hub_is_loopback(&server.base) {
        config.proxy(None)
    } else {
        config
    };
    let remaining = timeout
        .checked_sub(started.elapsed())
        .filter(|t| !t.is_zero())
        .ok_or("Upload timed out")?;
    let agent = server.build_agent(config.timeout_global(Some(remaining)).build());
    let mut request = agent.post(&url).header("Content-Type", "application/octet-stream");
    #[cfg(feature = "desktop-sidecar-bearer")]
    let auth = server.auth_header_for_url(&url)?;
    #[cfg(not(feature = "desktop-sidecar-bearer"))]
    let auth = server.auth_header();
    if let Some(auth) = auth {
        request = request.header("Authorization", auth);
    }
    for (name, value) in server.request_headers() {
        request = request.header(name, value);
    }
    let mut response = request.send(bytes).map_err(|error| format!("Upload failed: {error}"))?;
    if !(200..300).contains(&response.status().as_u16()) {
        return Err(format!("Upload refused (HTTP {})", response.status().as_u16()));
    }
    let receipt: serde_json::Value = serde_json::from_reader(response.body_mut().as_reader().take(64 * 1024))
        .map_err(|e| format!("Could not read upload receipt: {e}"))?;
    receipt_path(receipt)
}

/// In a page the browser's own `fetch` (`page_fetch`): the hub's routes are the
/// connection's, outside the app's network grants.
#[cfg(target_arch = "wasm32")]
async fn upload(
    server: Server,
    scope: String,
    name: String,
    bytes: Vec<u8>,
    timeout: Duration,
) -> Result<String, String> {
    use super::page_fetch::send;
    let started = nsh_core::time::Instant::now();
    let remaining = || timeout.checked_sub(started.elapsed()).filter(|t| !t.is_zero()).ok_or_else(|| "Upload timed out".to_owned());
    let receipt = |answer: super::page_fetch::PageAnswer| -> Result<serde_json::Value, String> {
        if !answer.ok() {
            return Err(format!("Upload refused (HTTP {})", answer.status));
        }
        serde_json::from_slice(&answer.body).map_err(|e| e.to_string())
    };
    let info = send(&server, "GET", &format!("{}/api/info?{scope}", server.base), &[], None, remaining()?, 64 * 1024)
        .await
        .map_err(|error| format!("Attachment upload failed: {error}"))?;
    let url = write_url(&server, &receipt(info)?, &scope, &name)?;
    let headers = [("Content-Type".to_owned(), "application/octet-stream".to_owned())];
    let written = send(&server, "POST", &url, &headers, Some(&bytes), remaining()?, 64 * 1024)
        .await
        .map_err(|error| format!("Attachment upload failed: {error}"))?;
    receipt_path(receipt(written)?)
}

#[cfg(not(target_arch = "wasm32"))]
fn hub_is_loopback(base: &str) -> bool {
    nsh_core::access::parse_url(base).is_some_and(|url| {
        let host = url.host.trim_matches(['[', ']']);
        host == "localhost" || host.parse::<std::net::IpAddr>().is_ok_and(|ip| ip.is_loopback())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn images_and_text_go_inline_and_unreadable_files_need_a_path() {
        assert!(!needs_path("image/png"));
        assert!(!needs_path("text/markdown"));
        assert!(!needs_path("application/pdf"));
        assert!(needs_path(
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        ));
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

#[cfg(all(test, not(target_arch = "wasm32")))]
mod transport_tests;
