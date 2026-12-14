//! The desktop shell's native half where NSH 0.9.0 has no TS API: picking
//! paths (NSH's picker hands over bytes, the desktop bridge's `openDialog`
//! hands over paths), saving a file where the user chooses, opening a path
//! in its app and revealing it in the file manager, and the CPU
//! architecture packages/ui picks update assets by. NSH's core carries the
//! dialogs and openers out on every desktop (`pick_paths`,
//! `pick_save_path`, `open_path`, `reveal_path`); the checks the Electron
//! main process makes before it touches a path (`validateLocalPath`) are
//! made here, not in TSX.

use std::path::{Path, PathBuf};

use nsh_core::{
    file_dialog::{FileFilter, OpenDialog, SaveDialog},
    prelude::*,
};

use crate::download::DesktopDownload;

/// What `DesktopNative` can do on this platform.
#[derive(Clone, Debug, JsObject)]
pub struct DesktopCapabilities {
    /// `pick` and `save` show the system's panels.
    pub pick_paths: bool,
    /// `open` and `reveal` work.
    pub open_paths: bool,
}

/// A file type group of `pick`.
#[derive(Clone, Debug, JsObject)]
pub struct PathFilter {
    /// What the panel calls it.
    pub name: String,
    /// Its extensions, without the dot.
    pub extensions: Vec<String>,
}

/// What `pick` asks for, as the Electron app's `openDialog` options.
#[derive(Clone, Debug, JsObject)]
pub struct PickPaths {
    /// Directories instead of files.
    pub directory: bool,
    /// Several at once.
    pub multiple: bool,
    /// The panel's title.
    pub title: Option<String>,
    /// Where it opens.
    pub default_path: Option<String>,
    /// The file types offered; empty: any.
    pub filters: Vec<PathFilter>,
}

const DESKTOP: bool = cfg!(any(target_os = "macos", target_os = "linux", target_os = "windows"));

/// Paths and the machine, for the desktop bridge.
#[module]
pub struct DesktopNative;

#[module]
impl DesktopNative {
    /// Wait for the native startup content transaction before importing the app.
    pub async fn wait_for_startup_paint() -> String {
        #[cfg(target_os = "macos")]
        {
            use nsh_platform_macos::{StartupPaint, wait_for_startup_paint};
            let (send, receive) = tokio::sync::oneshot::channel();
            wait_for_startup_paint(move |result| {
                let _ = send.send(result);
            });
            match receive.await.unwrap_or(StartupPaint::TimedOut) {
                StartupPaint::Painted => "painted",
                StartupPaint::NotRequired => "notRequired",
                StartupPaint::TimedOut => "timedOut",
            }
            .into()
        }
        #[cfg(not(target_os = "macos"))]
        "notRequired".into()
    }

    /// Whether the commands still held for their headed proof are built in
    /// (feature `desktop-unproven`).
    pub fn unproven() -> bool {
        cfg!(feature = "desktop-unproven")
    }

    /// The CPU architecture in Node's names (`arm64`, `x64`), as the Electron
    /// app's `process.arch`.
    pub fn arch() -> String {
        node_arch(std::env::consts::ARCH).to_owned()
    }

    /// Whether the updater probe runs in this launch: the environment
    /// variable `OPENCHAMBER_NSH_UPDATER_PROBE` names its log file
    /// (`tools/desktop/updater-e2e.mjs` sets it) in a build the e2e made.
    pub fn updater_probe() -> bool {
        probe_log_path().is_some()
    }

    /// Appends `line` to the updater probe's log; nothing without the probe.
    /// The file is the environment's, never one TSX names.
    pub fn probe_log(line: String) -> Result<(), String> {
        let Some(path) = probe_log_path() else { return Ok(()) };
        use std::io::Write;
        let mut file = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)
            .map_err(|error| format!("probe log: {error}"))?;
        writeln!(file, "{}", line.replace('\n', " ")).map_err(|error| format!("probe log: {error}"))
    }

    /// This machine's address on the local network, as the Electron app's
    /// `detectLanIPv4Address` finds it: the interface a UDP socket would
    /// route through to the internet (nothing is sent). `null` without one.
    pub fn lan_address() -> Option<String> {
        let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
        socket.connect("8.8.8.8:80").ok()?;
        let address = socket.local_addr().ok()?.ip();
        match address {
            std::net::IpAddr::V4(v4) if !v4.is_unspecified() && !v4.is_loopback() => Some(v4.to_string()),
            _ => None,
        }
    }

    /// What this platform supports.
    pub fn capabilities() -> DesktopCapabilities {
        DesktopCapabilities { pick_paths: DESKTOP, open_paths: DESKTOP }
    }

    /// Shows the system's open dialog; resolves with the picked paths, or
    /// `null` when the user cancels.
    pub async fn pick(options: PickPaths) -> Result<Option<Vec<String>>, String> {
        let mut dialog = if options.directory { OpenDialog::folders() } else { OpenDialog::files() };
        dialog = dialog.multiple(options.multiple);
        if let Some(title) = options.title.filter(|title| !title.trim().is_empty()) {
            dialog = dialog.title(title);
        }
        if let Some(directory) = options.default_path.filter(|path| Path::new(path).is_absolute()) {
            dialog = dialog.directory(directory);
        }
        if !options.directory {
            for filter in options.filters {
                let extensions: Vec<String> = filter
                    .extensions
                    .into_iter()
                    .filter(|extension| !extension.trim().is_empty() && extension.trim() != "*")
                    .collect();
                if !extensions.is_empty() {
                    dialog = dialog.filter(FileFilter::new(filter.name, extensions));
                }
            }
        }
        let picked = pick_paths(dialog).await?;
        Ok(picked.map(|paths| paths.into_iter().map(|path| path.to_string_lossy().into_owned()).collect()))
    }

    /// Shows the system's save dialog for a file named `name` of the type
    /// `extension`, writes `contents` where the user chose, and resolves with
    /// that path, or `null` when the user cancels. The path comes from the
    /// dialog only.
    pub async fn save(name: String, extension: String, contents: String) -> Result<Option<String>, String> {
        let name = name.trim().to_owned();
        if name.is_empty() {
            return Err("Default file name is required".into());
        }
        let mut dialog = SaveDialog::new().file_name(name);
        let extension = extension.trim().trim_start_matches('.').to_owned();
        if !extension.is_empty() {
            dialog = dialog.filter(FileFilter::new(extension.to_uppercase(), [extension]));
        }
        let Some(path) = pick_save_path(dialog).await? else { return Ok(None) };
        std::fs::write(&path, contents).map_err(|error| format!("Failed to save file: {error}"))?;
        Ok(Some(path.to_string_lossy().into_owned()))
    }

    /// Opens a one-use download sink at the destination the user picked.
    /// The app supplies a suggested name and never gets the path.
    pub async fn begin_download(name: String) -> Result<Option<Instance<DesktopDownload>>, String> {
        if !DESKTOP {
            return Err("Native download saving is not available".into());
        }
        let valid_name = !name.trim().is_empty()
            && !name.contains(['/', '\\', '\0'])
            && matches!(Path::new(&name).components().next(), Some(std::path::Component::Normal(_)));
        let dialog = SaveDialog::new().file_name(if valid_name { name } else { "file".into() });
        let Some(path) = pick_save_path(dialog).await? else { return Ok(None) };
        let download = crate::sync::off_thread(move || DesktopDownload::begin(path)).await??;
        Ok(Some(Instance::new(download)))
    }

    /// Opens `path` in its default app, or in the app named `app` (macOS
    /// only, as the Electron app), once it is a local path the user can read.
    pub async fn open(path: String, app: Option<String>) -> Result<(), String> {
        let path = validate_local_path(&path)?;
        match app.map(|name| name.trim().to_owned()).filter(|name| !name.is_empty()) {
            Some(app) => open_in_app(&path.path, &app),
            None => open_path(path.path).await,
        }
    }

    /// Shows `path` in the file manager: a directory opens, a file is
    /// selected in its folder.
    pub async fn reveal(path: String) -> Result<(), String> {
        let path = validate_local_path(&path)?;
        if path.directory { open_path(path.path).await } else { reveal_path(path.path).await }
    }

    /// The Linux primary selection's text, as the Electron app's
    /// `clipboard.selection.readText`: the middle-click buffer, not the
    /// regular clipboard. Empty on the other desktops, as Electron exposes
    /// no selection there.
    pub async fn read_selection() -> Result<String, String> {
        #[cfg(target_os = "linux")]
        return selection::read().await;
        #[cfg(not(target_os = "linux"))]
        Ok(String::new())
    }

    /// Replaces the Linux primary selection with `text`, as the Electron
    /// app's `clipboard.selection.writeText`; `false` on the other desktops.
    pub async fn write_selection(text: String) -> Result<bool, String> {
        #[cfg(target_os = "linux")]
        return selection::write(text).await;
        #[cfg(not(target_os = "linux"))]
        {
            let _ = text;
            Ok(false)
        }
    }
}

/// The primary selection is GDK's, so it is read and written on the GTK
/// main loop; the engine awaits the answer.
#[cfg(target_os = "linux")]
mod selection {
    use nsh_core::prelude::*;
    use nsh_platform_linux::gtk4::{gio, prelude::*};
    use tokio::sync::oneshot;

    pub(super) async fn read() -> Result<String, String> {
        let (send, receive) = oneshot::channel();
        run_on_main_thread(move || {
            let Some(window) = nsh_platform_linux::presenting_window() else {
                let _ = send.send(Ok(String::new()));
                return;
            };
            window.primary_clipboard().read_text_async(None::<&gio::Cancellable>, move |result| {
                let _ = send.send(result.map(|text| text.map(|text| text.to_string()).unwrap_or_default()).map_err(|error| error.to_string()));
            });
        })
        .await
        .map_err(|error| error.to_string())?;
        receive.await.map_err(|error| error.to_string())?
    }

    pub(super) async fn write(text: String) -> Result<bool, String> {
        run_on_main_thread(move || {
            let Some(window) = nsh_platform_linux::presenting_window() else { return false };
            window.primary_clipboard().set_text(&text);
            true
        })
        .await
        .map_err(|error| error.to_string())
    }
}

/// `open -a app path`, as the Electron app runs it: the app's name and the
/// path go as arguments of their own, never through a shell.
#[cfg(target_os = "macos")]
fn open_in_app(path: &Path, app: &str) -> Result<(), String> {
    let mut child = std::process::Command::new("/usr/bin/open")
        .arg("-a")
        .arg(app)
        .arg(path)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|error| format!("Failed to open path: {error}"))?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn open_in_app(_: &Path, _: &str) -> Result<(), String> {
    let platform = if cfg!(target_os = "windows") { "Windows" } else { "Linux" };
    Err(format!(
        "Opening paths in a specific app is not supported on {platform} yet. Use the default open action instead."
    ))
}

/// Only a build made by the e2e (`OPENCHAMBER_NSH_UPDATER_PROBE_BUILD` set
/// while it packages) reads the variable; a release build never runs the
/// probe, whatever its environment holds.
fn probe_log_path() -> Option<PathBuf> {
    option_env!("OPENCHAMBER_NSH_UPDATER_PROBE_BUILD")?;
    std::env::var_os("OPENCHAMBER_NSH_UPDATER_PROBE").map(PathBuf::from).filter(|path| path.is_absolute())
}

fn node_arch(rust: &str) -> &str {
    match rust {
        "aarch64" => "arm64",
        "x86_64" => "x64",
        "x86" => "ia32",
        "arm" => "arm",
        other => other,
    }
}

#[derive(Debug)]
pub(crate) struct LocalPath {
    pub(crate) path: PathBuf,
    pub(crate) directory: bool,
}

/// The Electron app's `validateLocalPath`: an absolute path that exists and
/// that the user can read (a directory: list).
pub(crate) fn validate_local_path(raw: &str) -> Result<LocalPath, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Path is required".into());
    }
    let path = Path::new(trimmed);
    if !path.is_absolute() {
        return Err(format!("Path is not absolute: {trimmed}"));
    }
    let metadata = std::fs::metadata(path).map_err(|error| access_error(trimmed, &error))?;
    let readable = if metadata.is_dir() {
        std::fs::read_dir(path).map(|_| ())
    } else if metadata.is_file() {
        std::fs::File::open(path).map(|_| ())
    } else {
        Ok(())
    };
    readable.map_err(|error| access_error(trimmed, &error))?;
    Ok(LocalPath { path: path.to_path_buf(), directory: metadata.is_dir() })
}

fn access_error(path: &str, error: &std::io::Error) -> String {
    match error.kind() {
        std::io::ErrorKind::NotFound | std::io::ErrorKind::NotADirectory => format!("Path does not exist: {path}"),
        std::io::ErrorKind::PermissionDenied => format!("Path is not accessible: {path}"),
        _ => format!("Path could not be checked: {error}"),
    }
}

#[cfg(test)]
mod tests {
    use super::{node_arch, validate_local_path};

    #[test]
    fn names_the_architecture_as_node_does() {
        assert_eq!(node_arch("aarch64"), "arm64");
        assert_eq!(node_arch("x86_64"), "x64");
    }

    #[test]
    fn refuses_a_relative_an_empty_or_a_missing_path() {
        assert_eq!(validate_local_path("  ").err().as_deref(), Some("Path is required"));
        assert!(validate_local_path("relative/file").unwrap_err().contains("not absolute"));
        let missing = std::env::temp_dir().join("openchamber-desktop-missing-path");
        assert!(validate_local_path(missing.to_str().unwrap()).unwrap_err().contains("does not exist"));
    }

    #[test]
    fn takes_a_readable_file_and_directory() {
        let dir = std::env::temp_dir().join(format!("openchamber-desktop-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("note.txt");
        std::fs::write(&file, "x").unwrap();
        let checked = validate_local_path(file.to_str().unwrap()).unwrap();
        assert!(!checked.directory);
        assert!(validate_local_path(dir.to_str().unwrap()).unwrap().directory);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
