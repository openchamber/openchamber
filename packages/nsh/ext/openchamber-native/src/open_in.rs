//! "Open in app": a project folder or a file in an editor, a terminal or the
//! file manager, and which of the apps packages/ui offers are installed. On
//! macOS this is the Electron app's spec chain (`buildOpenProjectSpecs`,
//! `buildOpenFileSpecs`, `runSpecChain`): each candidate program run with
//! its arguments, never through a shell, until one succeeds; the installed
//! apps found as `resolveAppBundlePath` finds them, with icons from `sips`,
//! cached for a day in the app's cache folder. Windows (`windows-app-
//! discovery.mjs`) and Linux (desktop entries) are not built yet and say so.

use std::process::{Command, Stdio};

use nsh_core::prelude::*;
use serde_json::{Value, json};

use crate::desktop::validate_local_path;

const CACHE: &str = "discovered-apps.json";
const CACHE_VERSION: u64 = 3;
const CACHE_TTL_SECS: u64 = 60 * 60 * 24;
const JETBRAINS: &[&str] = &["pycharm", "intellij", "webstorm", "phpstorm", "rider", "rustrover", "android-studio"];

/// Opening paths in a chosen app, and which apps are installed.
#[module]
pub struct DesktopOpenIn;

#[module]
impl DesktopOpenIn {
    /// Whether this platform is built.
    pub fn supported() -> bool {
        cfg!(target_os = "macos")
    }

    /// Opens the folder `path` in app `app_id` named `app_name`.
    pub fn open_project(path: String, app_id: String, app_name: String) -> Result<(), String> {
        let (app_id, app_name) = (app_id.trim().to_lowercase(), app_name.trim().to_owned());
        if path.trim().is_empty() || app_id.is_empty() || app_name.is_empty() {
            return Err("Project path, app id, and app name are required".into());
        }
        let path = validate_local_path(&path).map_err(|error| error.replacen("Path", "Project path", 1))?.path;
        let path = path.to_string_lossy().into_owned();
        run_chain(&project_specs(&path, &app_id, &app_name), &app_name)
    }

    /// Opens the file `path` in app `app_id` named `app_name`.
    pub fn open_file(path: String, app_id: String, app_name: String) -> Result<(), String> {
        let (app_id, app_name) = (app_id.trim().to_lowercase(), app_name.trim().to_owned());
        if path.trim().is_empty() || app_id.is_empty() || app_name.is_empty() {
            return Err("File path, app id, and app name are required".into());
        }
        let path = validate_local_path(&path).map_err(|error| error.replacen("Path", "File path", 1))?.path;
        let path = path.to_string_lossy().into_owned();
        run_chain(&file_specs(&path, &app_id, &app_name), &app_name)
    }

    /// The cached installed apps (JSON `{ apps, hasCache, isCacheStale }`).
    pub fn cached_apps() -> String {
        let cache = read_cache();
        let now = now_secs();
        let has_cache = cache.is_some();
        let stale = cache.as_ref().is_none_or(|cache| {
            cache.get("version").and_then(Value::as_u64) != Some(CACHE_VERSION)
                || now.saturating_sub(cache.get("updatedAt").and_then(Value::as_u64).unwrap_or(0)) > CACHE_TTL_SECS
        });
        let apps = cache.and_then(|cache| cache.get("apps").cloned()).unwrap_or(json!([]));
        json!({ "apps": apps, "hasCache": has_cache, "isCacheStale": stale }).to_string()
    }

    /// Finds which of `names` (JSON list of app names) are installed, with
    /// their icons, saves the result in the cache and resolves with it
    /// (JSON list of `{ name, iconDataUrl }`).
    pub async fn refresh_apps(names: String) -> Result<String, String> {
        let names: Vec<String> = serde_json::from_str::<Vec<Value>>(&names)
            .map_err(|_| "Invalid app list".to_owned())?
            .into_iter()
            .filter_map(|value| value.as_str().map(|name| name.trim().to_owned()))
            .filter(|name| !name.is_empty())
            .collect();
        let (send, receive) = tokio::sync::oneshot::channel();
        std::thread::spawn(move || {
            let _ = send.send(discover(names));
        });
        let apps = receive.await.map_err(|_| "App discovery stopped".to_owned())?;
        let cache = json!({ "version": CACHE_VERSION, "updatedAt": now_secs(), "apps": apps });
        if let Some(path) = cache_path() {
            let _ = std::fs::write(path, cache.to_string());
        }
        Ok(apps.to_string())
    }
}

struct Spec {
    program: String,
    args: Vec<String>,
}

fn spec(program: &str, args: &[&str]) -> Spec {
    Spec { program: program.into(), args: args.iter().map(|arg| (*arg).to_owned()).collect() }
}

fn cli(app_id: &str) -> Option<&'static str> {
    match app_id {
        "vscode" => Some("code"),
        "cursor" => Some("cursor"),
        "vscodium" => Some("codium"),
        "windsurf" => Some("windsurf"),
        "zed" => Some("zed"),
        _ => None,
    }
}

fn project_specs(path: &str, app_id: &str, app_name: &str) -> Vec<Spec> {
    if app_id == "finder" {
        return vec![spec("open", &[path])];
    }
    if matches!(app_id, "terminal" | "iterm2" | "ghostty") {
        return vec![spec("open", &["-a", app_name, path])];
    }
    let mut specs = Vec::new();
    if let Some(cli) = cli(app_id) {
        specs.push(spec(cli, &["-n", path]));
    }
    if JETBRAINS.contains(&app_id) {
        specs.push(spec("open", &["-na", app_name, "--args", path]));
    }
    specs.push(spec("open", &["-a", app_name, path]));
    specs
}

fn file_specs(path: &str, app_id: &str, app_name: &str) -> Vec<Spec> {
    if app_id == "finder" {
        return vec![spec("open", &["-R", path])];
    }
    if matches!(app_id, "terminal" | "iterm2" | "ghostty") {
        let parent =
            std::path::Path::new(path).parent().map(|dir| dir.to_string_lossy().into_owned()).unwrap_or_default();
        return vec![spec("open", &["-a", app_name, &parent])];
    }
    let mut specs = Vec::new();
    if let Some(cli) = cli(app_id) {
        specs.push(spec(cli, &[path]));
    }
    specs.push(spec("open", &["-a", app_name, path]));
    specs
}

fn run_chain(specs: &[Spec], app_name: &str) -> Result<(), String> {
    if !cfg!(target_os = "macos") {
        return Err("Opening in a chosen app is not available on this platform yet".into());
    }
    let mut failures = Vec::new();
    for spec in specs {
        match Command::new(&spec.program)
            .args(&spec.args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
        {
            Ok(status) if status.success() => return Ok(()),
            Ok(status) => failures.push(format!("{} exited {}", spec.program, status.code().unwrap_or(-1))),
            Err(error) => failures.push(format!("{}: {error}", spec.program)),
        }
    }
    Err(format!("Failed to open in {app_name}: {}", failures.join("; ")))
}

fn discover(names: Vec<String>) -> Value {
    let mut seen = std::collections::HashSet::new();
    let mut apps = Vec::new();
    for name in names.into_iter().filter(|name| seen.insert(name.clone())) {
        let Some(bundle) = bundle_path(&name) else { continue };
        apps.push(json!({ "name": name, "iconDataUrl": icon_data_url(&bundle, &name) }));
    }
    Value::Array(apps)
}

fn bundle_path(name: &str) -> Option<std::path::PathBuf> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    let bundle = if name.ends_with(".app") { name.to_owned() } else { format!("{name}.app") };
    if bundle.contains('/') {
        return None;
    }
    let home = std::env::var_os("HOME").map(std::path::PathBuf::from).unwrap_or_default();
    let candidates = [
        std::path::PathBuf::from("/Applications").join(&bundle),
        std::path::PathBuf::from("/System/Applications").join(&bundle),
        std::path::PathBuf::from("/System/Applications/Utilities").join(&bundle),
        home.join("Applications").join(&bundle),
    ];
    if let Some(found) = candidates.into_iter().find(|candidate| candidate.exists()) {
        return Some(found);
    }
    let output =
        Command::new("mdfind").args(["-name", &bundle]).stdin(Stdio::null()).stderr(Stdio::null()).output().ok()?;
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(std::path::PathBuf::from)
}

fn icon_data_url(bundle: &std::path::Path, name: &str) -> Value {
    let resources = bundle.join("Contents").join("Resources");
    let Ok(entries) = std::fs::read_dir(&resources) else { return Value::Null };
    let mut icons: Vec<_> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "icns"))
        .collect();
    icons.sort_by_key(|path| {
        !path.file_stem().is_some_and(|stem| stem.to_string_lossy().to_lowercase().contains("appicon"))
    });
    let Some(icon) = icons.first() else { return Value::Null };
    let safe: String = name.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '_' }).collect();
    let out = std::env::temp_dir().join(format!("openchamber-icon-{safe}-{}-{}.png", std::process::id(), now_secs()));
    let converted = Command::new("sips")
        .args(["-s", "format", "png", "-Z", "32"])
        .arg(icon)
        .arg("--out")
        .arg(&out)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success());
    let bytes = converted.then(|| std::fs::read(&out).ok()).flatten();
    let _ = std::fs::remove_file(&out);
    bytes.map(|bytes| Value::String(format!("data:image/png;base64,{}", base64(&bytes)))).unwrap_or(Value::Null)
}

pub(crate) fn base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (u32::from(chunk[0]) << 16)
            | (u32::from(*chunk.get(1).unwrap_or(&0)) << 8)
            | u32::from(*chunk.get(2).unwrap_or(&0));
        for (index, shift) in [18, 12, 6, 0].into_iter().enumerate() {
            if index <= chunk.len() {
                out.push(TABLE[((n >> shift) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

fn now_secs() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn cache_path() -> Option<std::path::PathBuf> {
    let dir = nsh_core::cache_dir()?;
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join(CACHE))
}

fn read_cache() -> Option<Value> {
    serde_json::from_slice(&std::fs::read(cache_path()?).ok()?).ok()
}

#[cfg(test)]
mod tests {
    use super::{base64, file_specs, project_specs};

    #[test]
    fn builds_electrons_launch_candidates() {
        let specs: Vec<_> =
            project_specs("/p", "vscode", "Visual Studio Code").into_iter().map(|s| (s.program, s.args)).collect();
        assert_eq!(specs[0], ("code".to_owned(), vec!["-n".to_owned(), "/p".to_owned()]));
        assert_eq!(specs[1].1, vec!["-a", "Visual Studio Code", "/p"]);
        let finder: Vec<_> = file_specs("/p/a.txt", "finder", "Finder").into_iter().map(|s| s.args).collect();
        assert_eq!(finder, vec![vec!["-R".to_owned(), "/p/a.txt".to_owned()]]);
        assert_eq!(project_specs("/p", "rider", "Rider").len(), 2);
    }

    #[test]
    fn encodes_base64() {
        assert_eq!(base64(b"Man"), "TWFu");
        assert_eq!(base64(b"Ma"), "TWE=");
        assert_eq!(base64(b"M"), "TQ==");
    }
}
