//! A remote editor link for a project on an SSH machine, as the Electron
//! app's `ssh-editor-url.mjs` plans it: the editor connects with its own
//! SSH, so the link names the host, user and port that make `ssh -G` resolve
//! the same connection settings as the tunnel's (identity, proxy jump, host
//! key alias...); a link that would reach the machine differently is not
//! made, and the reply names the settings that differ.

use std::{
    collections::HashMap,
    process::{Command, Stdio},
    time::{Duration, Instant},
};

use serde_json::{Value, json};

use super::SshCommand;

const APP_IDS: &[&str] = &["vscode", "vscode-insiders", "zed"];
const SETTINGS: &[(&str, &str)] = &[
    ("hostname", "HostName"),
    ("user", "User"),
    ("port", "Port"),
    ("identityfile", "IdentityFile"),
    ("certificatefile", "CertificateFile"),
    ("identitiesonly", "IdentitiesOnly"),
    ("identityagent", "IdentityAgent"),
    ("proxyjump", "ProxyJump"),
    ("proxycommand", "ProxyCommand"),
    ("hostkeyalias", "HostKeyAlias"),
    ("userknownhostsfile", "UserKnownHostsFile"),
    ("pubkeyauthentication", "PubkeyAuthentication"),
    ("preferredauthentications", "PreferredAuthentications"),
];

type Dump = HashMap<String, Vec<String>>;

pub(super) fn refusal(reason: &str, settings: &[&str]) -> Value {
    json!({ "opened": false, "reason": reason, "settings": settings })
}

pub(super) fn plan(app_id: &str, parsed: Option<&SshCommand>, project_path: &str) -> Value {
    let Some(parsed) = parsed else { return refusal("instance-changed", &[]) };
    let app_id = app_id.trim().to_lowercase();
    let path = project_path.trim();
    if !APP_IDS.contains(&app_id.as_str()) || !stays_on_machine(path) {
        return refusal("unsupported", &[]);
    }
    let Ok(connection) = dump(&parsed.destination, &parsed.args) else { return refusal("unresolved", &[]) };
    let user = first(&connection, "user");
    let port = first(&connection, "port");
    let mut candidates = Vec::new();
    for host in [destination_host(&parsed.destination), first(&connection, "hostname")] {
        if names_machine(&app_id, &host) && !candidates.contains(&host) {
            candidates.push(host);
        }
    }
    if candidates.is_empty() {
        return refusal("unsupported", &[]);
    }
    let mut differing: Vec<&str> = Vec::new();
    for host in candidates {
        let carries_port = app_id == "zed"
            || dump(&host, &[]).is_ok_and(|plain| first(&plain, "hostname").eq_ignore_ascii_case(&host));
        let mut args = vec!["-l".to_owned(), user.clone()];
        if carries_port {
            args.extend(["-p".to_owned(), port.clone()]);
        }
        let Ok(editor) = dump(&host, &args) else { return refusal("unresolved", &[]) };
        let mismatch: Vec<&str> = SETTINGS
            .iter()
            .filter(|(key, _)| !same(key, connection.get(*key), editor.get(*key)))
            .map(|(_, name)| *name)
            .collect();
        if mismatch.is_empty() {
            return json!({ "url": link(&app_id, &host, &user, if carries_port { &port } else { "" }, path) });
        }
        if differing.is_empty() || mismatch.len() < differing.len() {
            differing = mismatch;
        }
    }
    refusal("settings-mismatch", &differing)
}

/// Whether a link can carry `host` as it is. Zed's link has it in the open, where an alias of
/// `~/.ssh/config` such as `work/box` would be read as machine `work`.
fn names_machine(app_id: &str, host: &str) -> bool {
    !host.is_empty() && !host.starts_with('-') && !(app_id == "zed" && host.contains(['/', '?', '#', '@', '\\']))
}

/// Whether `path` is absolute with no `.` or `..` part. The machine stands in
/// the link's path before it, and whoever reads the link as a URL would let
/// `/../other` take the machine's place.
fn stays_on_machine(path: &str) -> bool {
    path.starts_with('/') && !path.split('/').any(|part| matches!(part, "." | ".."))
}

fn dump(destination: &str, args: &[String]) -> Result<Dump, String> {
    let mut child = Command::new("ssh")
        .args(args)
        .args(["-G", destination])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    #[cfg(windows)]
    let _ = super::windows_job::ends_with_app(&child);
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("ssh -G timed out".into());
            }
        }
    }
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err("ssh -G failed".into());
    }
    let mut settings = Dump::new();
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        let Some((key, value)) = line.trim().split_once(' ') else { continue };
        let value = value.trim();
        if !value.is_empty() {
            settings.entry(key.to_lowercase()).or_default().push(value.to_owned());
        }
    }
    Ok(settings)
}

fn first(settings: &Dump, key: &str) -> String {
    settings.get(key).and_then(|values| values.first()).cloned().unwrap_or_default()
}

fn same(key: &str, left: Option<&Vec<String>>, right: Option<&Vec<String>>) -> bool {
    let (left, right) = (left.map(Vec::as_slice).unwrap_or_default(), right.map(Vec::as_slice).unwrap_or_default());
    if key == "hostname" {
        return left.first().map(|h| h.to_lowercase()) == right.first().map(|h| h.to_lowercase());
    }
    left == right
}

fn destination_host(destination: &str) -> String {
    if let Some(rest) = destination.strip_prefix("ssh://").or_else(|| destination.strip_prefix("SSH://")) {
        let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
        let host = authority.rsplit_once('@').map_or(authority, |(_, host)| host);
        let host = if let Some(inner) = host.strip_prefix('[') {
            inner.split(']').next().unwrap_or_default()
        } else {
            host.split(':').next().unwrap_or_default()
        };
        return host.to_owned();
    }
    destination.rsplit_once('@').map_or(destination, |(_, host)| host).to_owned()
}

fn encode_component(segment: &str) -> String {
    segment
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

fn link(app_id: &str, host: &str, user: &str, port: &str, path: &str) -> String {
    let path: String = path.split('/').map(encode_component).collect::<Vec<_>>().join("/");
    if app_id == "zed" {
        let host = if host.contains(':') { format!("[{host}]") } else { host.to_owned() };
        let port = if port.is_empty() { String::new() } else { format!(":{port}") };
        return format!("zed://ssh/{}@{host}{port}{path}", encode_component(user));
    }
    let port = port.parse::<u64>().map(|port| format!(",\"port\":{port}")).unwrap_or_default();
    let remote = format!("{{\"hostName\":{},\"user\":{}{port}}}", json!(host), json!(user));
    let authority: String = remote.bytes().map(|b| format!("{b:02x}")).collect();
    format!("{app_id}://vscode-remote/ssh-remote+{authority}{path}?windowId=_blank")
}

#[cfg(test)]
mod tests {
    use super::{SshCommand, destination_host, link, names_machine, plan, refusal};

    #[test]
    fn an_alias_that_a_zed_link_would_read_as_another_machine_is_not_put_in_it() {
        for host in ["work/box", "work?box", "work#box", "me@box", "work\\box"] {
            assert!(!names_machine("zed", host), "{host}");
            assert!(names_machine("vscode", host), "{host}");
        }
        for host in ["box", "box.test", "10.0.0.1", "::1"] {
            assert!(names_machine("zed", host), "{host}");
        }
        assert!(!names_machine("vscode", "-oProxyCommand=x") && !names_machine("zed", ""));
    }

    #[test]
    fn a_path_that_could_replace_the_machine_makes_no_link() {
        let machine = SshCommand { destination: "me@box".into(), args: Vec::new() };
        for app in ["zed", "vscode", "vscode-insiders"] {
            for path in ["/../evil.example/p", "/home/../../ssh-remote+evil.example/p", "/home/..", "/./p", "home", ""] {
                assert_eq!(plan(app, Some(&machine), path), refusal("unsupported", &[]), "{app} {path}");
            }
        }
        for (app, path) in [("zed", "/home/me/..hidden/a%2e%2e/.config"), ("vscode", "/home/me/a\\..\\b")] {
            let made = link(app, "box", "me", "22", path);
            let machine = link(app, "box", "me", "22", "/").replace("?windowId=_blank", "");
            assert!(!made.split('/').any(|part| matches!(part, "." | "..")), "{made}");
            assert!(made.starts_with(&machine), "{made}");
        }
    }

    #[test]
    fn builds_electrons_editor_links() {
        assert_eq!(
            link("zed", "box", "me", "2222", "/home/me/my project"),
            "zed://ssh/me@box:2222/home/me/my%20project"
        );
        let vscode = link("vscode", "box", "me", "", "/p");
        assert!(vscode.starts_with(
            "vscode://vscode-remote/ssh-remote+7b22686f73744e616d65223a22626f78222c2275736572223a226d65227d/p"
        ));
        assert_eq!(destination_host("me@box"), "box");
        assert_eq!(destination_host("ssh://me@[::1]:22"), "::1");
    }
}
