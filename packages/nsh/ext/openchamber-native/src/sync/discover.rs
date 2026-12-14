//! Finds the OpenChamber server this machine's desktop app runs, the way the
//! desktop app does: its settings file names the port and, when one is set,
//! the UI password. The file is only read. With a password, the app signs in
//! once and keeps only the client token the server gives it.

use std::path::PathBuf;

use nsh_core::prelude::*;
#[cfg(not(target_arch = "wasm32"))]
use opencode_kit::client::Server;
use serde_json::Value;
#[cfg(not(target_arch = "wasm32"))]
use serde_json::json;

#[cfg(any(not(target_arch = "wasm32"), test))]
const DEFAULT_PORT: u64 = 57123;

/// A server found on this machine.
#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct LocalServer {
    /// Its address.
    pub server: String,
    /// The client token to send, empty when the server has no password.
    pub token: String,
}

fn settings_path() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("OPENCHAMBER_DATA_DIR").filter(|dir| !dir.is_empty()) {
        return Some(PathBuf::from(dir).join("settings.json"));
    }
    let home = std::env::var_os("HOME")?;
    Some(PathBuf::from(home).join(".config").join("openchamber").join("settings.json"))
}

pub(super) fn linux_native_frame() -> bool {
    settings_path()
        .and_then(|path| std::fs::read_to_string(path).ok())
        .and_then(|text| serde_json::from_str::<Value>(&text).ok())
        .and_then(|settings| settings.get("desktopLinuxNativeFrame")?.as_bool())
        .unwrap_or(false)
}

#[cfg(any(not(target_arch = "wasm32"), test))]
pub(super) fn read_settings(text: &str) -> (u64, String) {
    let settings: Value = serde_json::from_str(text).unwrap_or(Value::Null);
    let port = settings
        .get("desktopLocalPort")
        .and_then(Value::as_u64)
        .filter(|port| (1..=65535).contains(port))
        .unwrap_or(DEFAULT_PORT);
    let password = settings.get("desktopUiPassword").and_then(Value::as_str).unwrap_or_default().trim().to_owned();
    (port, password)
}

#[cfg(not(target_arch = "wasm32"))]
pub(super) fn find() -> Result<LocalServer, String> {
    let path = settings_path().ok_or("no home folder to look for OpenChamber's settings in")?;
    let (port, password) = match std::fs::read_to_string(&path) {
        Ok(text) => read_settings(&text),
        Err(_) => (DEFAULT_PORT, String::new()),
    };
    let server = format!("http://127.0.0.1:{port}");
    let anonymous = Server::anonymous(&server);
    anonymous
        .get("/health")
        .map_err(|error| format!("no OpenChamber server answers at {server} ({error}); start OpenChamber first"))?;
    if password.is_empty() {
        return Ok(LocalServer { server, token: String::new() });
    }
    let answer = anonymous
        .write(
            "POST",
            "/auth/session",
            Some(json!({
                "password": password,
                "trustDevice": true,
                "issueClientToken": true,
                "clientLabel": "OpenChamber NSH Test",
                "deviceName": "OpenChamber NSH Test",
                "dedupeKey": "openchamber-nsh-testbuild",
            })),
        )
        .map_err(|error| format!("signing in to {server} failed: {error}"))?;
    let token = answer
        .get("clientToken")
        .and_then(Value::as_str)
        .filter(|token| !token.is_empty())
        .ok_or("the server signed in but gave no client token")?
        .to_owned();
    Ok(LocalServer { server, token })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_port_and_password_or_the_defaults() {
        assert_eq!(read_settings(r#"{"desktopLocalPort":63418,"desktopUiPassword":" pw "}"#), (63418, "pw".to_owned()));
        assert_eq!(read_settings("{}"), (DEFAULT_PORT, String::new()));
        assert_eq!(read_settings("not json"), (DEFAULT_PORT, String::new()));
    }
}
