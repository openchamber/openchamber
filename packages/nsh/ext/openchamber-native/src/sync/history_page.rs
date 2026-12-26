//! One page of a session's messages, with React's read retries
//! (`sync/retry.ts`) and its reading of a refusal.

use std::time::Duration;

use nsh_core::prelude::*;
use opencode_kit::client::Server;
use opencode_kit::model;

const RETRY_DELAYS: [Duration; 2] = [Duration::from_millis(500), Duration::from_secs(1)];

/// Why a page could not be read.
#[derive(Debug, Clone, Default, PartialEq)]
pub(super) struct PageError {
    message: String,
    /// The same request may be answered later.
    transient: bool,
    /// The session is gone, not only its folder.
    pub(super) missing: bool,
}

impl PageError {
    #[cfg(any(test, not(target_arch = "wasm32")))]
    pub(super) fn other(message: &str) -> Self {
        Self { message: message.into(), ..Self::default() }
    }

    fn refused(message: String, status: u16, tag: Option<&str>) -> Self {
        Self { message, transient: (500..600).contains(&status), missing: status == 404 && tag != Some("LocationNotFoundError") }
    }
}

impl From<&str> for PageError {
    fn from(message: &str) -> Self {
        Self { message: message.into(), ..Self::default() }
    }
}

impl From<PageError> for String {
    fn from(error: PageError) -> Self {
        error.message
    }
}

/// Reads a page of a session's messages at `path`, as opencode-kit's request
/// worker does.
#[cfg(not(target_arch = "wasm32"))]
pub(super) async fn read_page(server: Server, path: String) -> Result<model::WireMessagePage, PageError> {
    use opencode_kit::wire_error::WireKind;
    let read = super::off_thread(move || server.read_message_page(&path, true, false)).await.map_err(|error| PageError::other(&error))?;
    read.map(|(page, _)| page).map_err(|error| match &error.kind {
        WireKind::Status { status, tag, .. } => PageError::refused(error.to_string(), *status, tag.as_deref()),
        kind => PageError {
            message: error.to_string(),
            transient: matches!(kind, WireKind::Unreachable(_) | WireKind::TimedOut | WireKind::Dropped(_)),
            missing: false,
        },
    })
}

/// In a page the browser's own `fetch` (`page_fetch`): opencode-kit's blocking
/// client refuses a message page outside task work, which NSH never runs.
#[cfg(target_arch = "wasm32")]
pub(super) async fn read_page(server: Server, path: String) -> Result<model::WireMessagePage, PageError> {
    let headers = [("X-OpenCode-Capabilities".to_owned(), opencode_kit::client::MEDIA_CAPABILITY.to_owned())];
    let url = format!("{}{path}", server.base);
    let under_way = (!path.contains("&cursor=")).then(|| super::read_page::begin(url.clone()));
    let answer = super::page_fetch::send(&server, "GET", &url, &headers, None, Duration::from_secs(30), 32 << 20)
        .await
        .map_err(|message| PageError { message, transient: true, missing: false })?;
    if !answer.ok() {
        let body = serde_json::from_slice::<serde_json::Value>(&answer.body).unwrap_or_default();
        return Err(PageError::refused(format!("Could not read the session's messages (HTTP {})", answer.status), answer.status, body["_tag"].as_str()));
    }
    let page = model::parse_wire_page(&answer.body).map_err(|error| PageError { message: error.to_string(), ..PageError::default() })?;
    if let Some(under_way) = under_way {
        under_way.keep(answer.body);
    }
    Ok(page)
}

/// Asks again when the server may answer later, while the reader still wants the page.
pub(super) async fn read_page_retrying(server: &Server, path: &str, is_current: &impl Fn() -> bool) -> Result<model::WireMessagePage, PageError> {
    for delay in RETRY_DELAYS {
        match read_page(server.clone(), path.to_owned()).await {
            Err(error) if error.transient && is_current() => timer(delay).await,
            read => return read,
        }
    }
    read_page(server.clone(), path.to_owned()).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_server_fault_is_asked_again_and_only_a_lost_session_is_missing() {
        let refused = |status, tag| PageError::refused(String::new(), status, tag);
        assert!(refused(503, None).transient);
        assert!(!refused(400, None).transient);
        assert!(refused(404, Some("SessionNotFoundError")).missing);
        assert!(!refused(404, Some("LocationNotFoundError")).missing);
    }
}
