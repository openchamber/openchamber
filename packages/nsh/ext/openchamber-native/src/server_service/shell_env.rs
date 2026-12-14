//! The user's login shell environment for the server it starts, as the
//! Electron app's `createShellEnvironmentLoader`: an app opened from the
//! Dock or a desktop file has launchd's or the session's `PATH`, not the
//! one the user's shell sets, so OpenCode would not find the tools the user
//! installed. The shell runs as `$SHELL -il -c` (then `-l`), 5 s and 1 MB at
//! most; what it prints before the marker (startup noise) is dropped. The
//! snapshot reaches the service as a 0600 file it reads and deletes
//! (`launch.mjs`'s `OPENCHAMBER_SERVICE_LOGIN_SHELL_ENV`), never on a command
//! line. Windows has none: an app started there has the user's environment.

use std::{
    collections::BTreeMap,
    io::Read,
    path::Path,
    process::{Command, Stdio},
    sync::OnceLock,
    time::{Duration, Instant},
};

const MARKER: &str = "__OPENCHAMBER_ENV__";
const END_MARKER: &str = "__OPENCHAMBER_ENV_END__";
const TIMEOUT: Duration = Duration::from_secs(5);
const MAX_OUTPUT: u64 = 1024 * 1024;

/// The snapshot, probed once per app run.
pub(super) fn snapshot() -> Option<&'static BTreeMap<String, String>> {
    static SNAPSHOT: OnceLock<Option<BTreeMap<String, String>>> = OnceLock::new();
    SNAPSHOT.get_or_init(load).as_ref()
}

/// Writes the snapshot to a new 0600 file in `run_dir` for the service;
/// `""` without one.
pub(super) fn write_for_service(run_dir: &Path, unique: &str) -> String {
    let Some(env) = snapshot() else { return String::new() };
    let Ok(bytes) = serde_json::to_vec(env) else { return String::new() };
    let path = run_dir.join(format!("shell-env-{unique}.json"));
    match crate::hosts::write_private(&path, &bytes) {
        Ok(()) => path.display().to_string(),
        Err(_) => String::new(),
    }
}

fn load() -> Option<BTreeMap<String, String>> {
    if cfg!(windows) {
        return None;
    }
    let shell =
        std::env::var("SHELL")
        .ok()
        .filter(|shell| !shell.trim().is_empty())
        .or_else(account_shell)
        .unwrap_or_else(|| "/bin/sh".into());
    let name = Path::new(&shell).file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    if name == "nu" || name == "nu.exe" {
        return None;
    }
    probe(&shell, "-il").or_else(|| probe(&shell, "-l"))
}

/// The shell of the user's account, for a process started without `SHELL`.
#[cfg(unix)]
fn account_shell() -> Option<String> {
    // SAFETY: `getpwuid` returns the calling user's entry or null; its
    // `pw_shell` is a NUL-terminated string read at once.
    unsafe {
        let entry = libc::getpwuid(libc::getuid());
        if entry.is_null() || (*entry).pw_shell.is_null() {
            return None;
        }
        let shell = std::ffi::CStr::from_ptr((*entry).pw_shell).to_string_lossy().into_owned();
        (!shell.is_empty()).then_some(shell)
    }
}

#[cfg(not(unix))]
fn account_shell() -> Option<String> {
    None
}

fn probe(shell: &str, mode: &str) -> Option<BTreeMap<String, String>> {
    let command = format!("echo {MARKER}; env -0 && echo {END_MARKER}");
    let mut child = Command::new(shell)
        .args([mode, "-c", &command])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let stdout = child.stdout.take()?;
    let (send, receive) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut bytes = Vec::new();
        let read = stdout.take(MAX_OUTPUT + 1).read_to_end(&mut bytes);
        let _ = send.send(read.ok().map(|_| bytes));
    });
    let deadline = Instant::now() + TIMEOUT;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(25)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
        }
    };
    let bytes = receive.recv_timeout(Duration::from_millis(500)).ok().flatten()?;
    if !status?.success() || bytes.len() as u64 > MAX_OUTPUT {
        return None;
    }
    parse(&String::from_utf8_lossy(&bytes))
}

fn parse(output: &str) -> Option<BTreeMap<String, String>> {
    let end_line = format!("{END_MARKER}\n");
    if !output.contains(&end_line) {
        return None;
    }
    let marker_line = format!("{MARKER}\n");
    let body = output.rfind(&marker_line).map_or(output, |at| &output[at + marker_line.len()..]);
    let body = body.rfind(&end_line).map_or(body, |at| &body[..at]);
    let env: BTreeMap<String, String> = body
        .split('\0')
        .filter_map(|entry| entry.split_once('='))
        .filter(|(key, _)| !key.is_empty())
        .map(|(key, value)| (key.to_owned(), value.to_owned()))
        .collect();
    (!env.is_empty()).then_some(env)
}

#[cfg(test)]
mod tests {
    use super::parse;

    #[test]
    fn drops_startup_noise() {
        let env = parse("motd\n__OPENCHAMBER_ENV__\nPATH=/opt/bin\0HOME=/h\0=x\0__OPENCHAMBER_ENV_END__\n").unwrap();
        assert_eq!(env.get("PATH").map(String::as_str), Some("/opt/bin"));
        assert_eq!(env.len(), 2);
        assert!(parse("PATH=/x\0").is_none());
    }
}
