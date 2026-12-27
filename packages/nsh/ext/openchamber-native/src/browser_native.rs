//! The browser panel's and the frame annotation's native operations on the
//! web views and windows NSH shows (Electron's `desktop_browser_*`,
//! `desktop_capture_page_rect`).
//!
//! A page capture is WebKit's own rendering of the page (an NSH patch); the
//! window rectangle is the window server's picture of the app's own window
//! (no Screen Recording permission: an app may picture its own windows). Uploads are staged in
//! the app's data folder, and only staged files can be given to a page.
//! Partition clearing, HTTP sign-in and the file grant need NSH patches
//! (`patches/nsh/pending`): they build only with `nsh-engine-drafts`.

use std::{
    collections::{HashMap, VecDeque},
    path::{Path, PathBuf},
    sync::{
        Mutex, OnceLock,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use nsh_core::{element::NodeRef, prelude::*};
use serde_json::{Value, json};

const UPLOAD_FOLDER: &str = "browser-uploads";
const UPLOAD_MAX_BYTES: usize = 25 * 1024 * 1024;
const UPLOAD_KEEP: Duration = Duration::from_secs(24 * 60 * 60);
const MAX_CAPTURE_POINTS: f64 = 4_000_000.0;
const FILE_GRANT_TTL: Duration = Duration::from_secs(10);

/// Native operations of the browser panel.
#[module]
pub struct BrowserNative;

#[module]
impl BrowserNative {
    /// Whether captures work here (macOS).
    pub fn captures() -> bool {
        cfg!(target_os = "macos")
    }

    /// Whether the patched engine operations are built in.
    pub fn engine_drafts() -> bool {
        cfg!(all(target_os = "macos", feature = "nsh-engine-drafts"))
    }

    /// The page web view `page` shows, rendered by WebKit (JSON `{ mime,
    /// base64, width, height }`): the page itself, whatever covers it.
    pub async fn capture_page(page: NodeRef) -> Result<String, String> {
        let (send, receive) = tokio::sync::oneshot::channel();
        run_on_main_thread(move || platform::capture_page(page.0, send)).await.map_err(|e| e.to_string())??;
        let (jpeg, width, height) = receive.await.map_err(|_| "WebKit did not answer".to_owned())??;
        Ok(json!({ "mime": "image/jpeg", "base64": crate::open_in::base64(&jpeg), "width": width, "height": height })
            .to_string())
    }

    /// Runs `expression` (awaited) in page `page`, in a script world of its
    /// own: Electron's `openchamber-agent` or `openchamber-annotation`, which
    /// the page's scripts can neither read nor change. Resolves with JSON.
    pub async fn evaluate_page(page: NodeRef, world: String, expression: String) -> Result<String, String> {
        if world != "openchamber-agent" && world != "openchamber-annotation" {
            return Err("Unknown script world".into());
        }
        let body = format!("return JSON.stringify((await ({expression}\n)) ?? null);");
        let (send, receive) = tokio::sync::oneshot::channel();
        run_on_main_thread(move || platform::evaluate_page(page.0, &world, &body, send))
            .await
            .map_err(|e| e.to_string())??;
        receive.await.map_err(|_| "The page went away".to_owned())?
    }

    /// Loads page `page` again past every cache.
    pub async fn hard_reload_page(page: NodeRef) -> Result<(), String> {
        run_on_main_thread(move || platform::hard_reload_page(page.0)).await.map_err(|e| e.to_string())?
    }

    /// Shows page `page` and the pages after it at `factor` of their size.
    pub async fn set_page_zoom(page: NodeRef, factor: f64) -> Result<(), String> {
        run_on_main_thread(move || platform::set_page_zoom(page.0, factor)).await.map_err(|e| e.to_string())?
    }

    /// Opens Web Inspector for page `page`.
    pub async fn inspect_page(page: NodeRef) -> Result<(), String> {
        run_on_main_thread(move || platform::inspect_page(page.0)).await.map_err(|e| e.to_string())?
    }

    /// The rectangle `x`, `y`, `width`, `height` (points, from the top left
    /// of the content of the window the user is in) as the window shows it.
    pub async fn capture_window(x: f64, y: f64, width: f64, height: f64) -> Result<String, String> {
        if ![x, y, width, height].iter().all(|v| v.is_finite()) || width <= 0.0 || height <= 0.0 {
            return Err("The capture needs a rectangle with a size".into());
        }
        if width * height > MAX_CAPTURE_POINTS {
            return Err("Capture area is too large".into());
        }
        run_on_main_thread(move || platform::capture_window(x.max(0.0), y.max(0.0), width, height))
            .await
            .map_err(|e| e.to_string())?
    }

    /// Writes `files` (JSON list of `{ name, base64 }`) to a folder of
    /// their own in the app's data folder; resolves with their paths (JSON).
    pub fn stage_upload(files: String) -> Result<String, String> {
        let files: Vec<Value> = serde_json::from_str(&files).map_err(|_| "Every file needs a name and its data")?;
        if files.is_empty() {
            return Err("No files to stage".into());
        }
        let root = upload_root()?;
        prune(&root);
        let folder = root.join(unique_name());
        std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        let mut total = 0usize;
        let mut paths = Vec::new();
        for (index, file) in files.iter().enumerate() {
            let name = file.get("name").and_then(Value::as_str).map(base_name).unwrap_or_default();
            if name.is_empty() || name == "." || name == ".." {
                let _ = std::fs::remove_dir_all(&folder);
                return Err("Every file needs a name".into());
            }
            let bytes = file
                .get("base64")
                .and_then(Value::as_str)
                .and_then(decode_base64)
                .ok_or("Every file needs its data")?;
            total += bytes.len();
            if total > UPLOAD_MAX_BYTES {
                let _ = std::fs::remove_dir_all(&folder);
                return Err("The files are larger than an upload may be (25 MB)".into());
            }
            let dir = folder.join(index.to_string());
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let path = dir.join(&name);
            crate::hosts::write_private(&path, &bytes)?;
            paths.push(path.display().to_string());
        }
        Ok(json!(paths).to_string())
    }

    /// Clears the cookies and/or the cache and site storage of browsing
    /// partition `partition`; resolves with whether anything was asked for.
    pub async fn clear_partition(partition: String, cookies: bool, cache: bool) -> Result<bool, String> {
        allowed_partition(&partition)?;
        let (send, receive) = tokio::sync::oneshot::channel();
        run_on_main_thread(move || platform::clear_partition(&partition, cookies, cache, send))
            .await
            .map_err(|e| e.to_string())??;
        receive.await.map_err(|_| "WebKit did not answer".to_owned())
    }

    /// Marks every `openchamber-space-preview:` partition restricted: its
    /// web views are made only after `restrict_partition` compiled its rules.
    pub async fn restrict_space_previews() -> Result<(), String> {
        run_on_main_thread(platform::restrict_space_previews).await.map_err(|e| e.to_string())?
    }

    /// Lets the pages of space preview partition `partition` load only the
    /// tunnel origins `allowed` (JSON list of `http://host:port/`).
    pub async fn restrict_partition(partition: String, allowed: String) -> Result<(), String> {
        if !partition.starts_with("openchamber-space-preview:") {
            return Err("Only a space preview is restricted".into());
        }
        allowed_partition(&partition)?;
        let allowed: Vec<String> = serde_json::from_str(&allowed).map_err(|_| "Invalid origins")?;
        let (send, receive) = tokio::sync::oneshot::channel();
        run_on_main_thread(move || platform::restrict_partition(&partition, &allowed, send))
            .await
            .map_err(|e| e.to_string())??;
        receive.await.map_err(|_| "WebKit did not answer".to_owned())?
    }

    /// Decides the new windows page `page` (the panel's id `page_id`, in
    /// `partition`) asks for, as Electron's `browserPanelWindowOpenTarget`:
    /// popups open in a window of their own, tabs go to the panel
    /// (`next_open_tab_request`), the rest loads in place or not at all.
    pub async fn watch_open_windows(page: NodeRef, page_id: f64, partition: String) -> Result<(), String> {
        run_on_main_thread(move || platform::watch_open_windows(page.0, page_id, partition))
            .await
            .map_err(|e| e.to_string())?
    }

    /// Mirrors the panel's agent action mark of page `page_id`
    /// (`desktop_browser_agent_action`), which the window decisions read.
    pub fn set_agent_action(page_id: f64, active: bool, session_id: Option<String>) {
        let Ok(mut actions) = agent_actions().lock() else { return };
        if active {
            actions.insert(page_id.to_bits(), (session_id, None));
        } else if let Some(action) = actions.get_mut(&page_id.to_bits()) {
            action.1.get_or_insert_with(std::time::Instant::now);
        }
    }

    /// The next tab a page asked the panel to open (JSON: Electron's
    /// `{ webContentsId, url, background, referrer?, sessionId? }`).
    pub async fn next_open_tab_request() -> String {
        loop {
            let mut notified = std::pin::pin!(auth().notify.notified());
            notified.as_mut().enable();
            if let Some(request) = open_tabs().lock().ok().and_then(|mut queue| queue.pop_front()) {
                return request.to_string();
            }
            notified.await;
        }
    }

    /// Sends the HTTP sign-in challenges of page `page` (the panel's id
    /// `page_id`) to `next_auth_request`.
    pub async fn watch_auth(page: NodeRef, page_id: f64) -> Result<(), String> {
        run_on_main_thread(move || platform::watch_auth(page.0, page_id)).await.map_err(|e| e.to_string())?
    }

    /// The next sign-in request of a watched page (JSON: Electron's
    /// `{ requestId, webContentsId, url, retry }` and the realm).
    pub async fn next_auth_request() -> String {
        loop {
            let mut notified = std::pin::pin!(auth().notify.notified());
            notified.as_mut().enable();
            if let Some(request) = auth().queue.lock().ok().and_then(|mut queue| queue.pop_front()) {
                return request.to_string();
            }
            notified.await;
        }
    }

    /// Answers sign-in request `request_id`: the credentials for this
    /// request only, or `None` to cancel it. `false` when it no longer
    /// waits.
    pub async fn respond_auth(
        request_id: String,
        username: Option<String>,
        password: Option<String>,
    ) -> Result<bool, String> {
        let Some((node, id)) = auth().waiting.lock().ok().and_then(|mut waiting| waiting.remove(&request_id)) else {
            return Ok(false);
        };
        run_on_main_thread(move || platform::respond_auth(node, id, username.zip(password)))
            .await
            .map_err(|e| e.to_string())?
    }

    /// Gives the staged files `paths` (JSON list) to the next file chooser
    /// page `page` opens in the next seconds.
    pub async fn grant_files(page: NodeRef, paths: String) -> Result<(), String> {
        let root = upload_root()?;
        let root = std::fs::canonicalize(&root).map_err(|e| e.to_string())?;
        let paths: Vec<String> = serde_json::from_str(&paths).map_err(|_| "Invalid file list")?;
        let mut checked = Vec::new();
        for path in paths {
            let real = std::fs::canonicalize(&path).map_err(|_| "Only files staged for this upload can be attached")?;
            if !real.starts_with(&root) || real == root || !real.is_file() {
                return Err("Only files staged for this upload can be attached".into());
            }
            checked.push(real);
        }
        if checked.is_empty() {
            return Err("No files to attach".into());
        }
        run_on_main_thread(move || platform::grant_files(page.0, checked, FILE_GRANT_TTL))
            .await
            .map_err(|e| e.to_string())?
    }
}

type EvaluateSender = tokio::sync::oneshot::Sender<Result<String, String>>;
type CaptureSender = tokio::sync::oneshot::Sender<Result<(Vec<u8>, isize, isize), String>>;

struct Auth {
    queue: Mutex<VecDeque<Value>>,
    waiting: Mutex<HashMap<String, (nsh_core::NodeId, u64)>>,
    notify: tokio::sync::Notify,
}

fn auth() -> &'static Auth {
    static AUTH: OnceLock<Auth> = OnceLock::new();
    AUTH.get_or_init(|| Auth { queue: Mutex::default(), waiting: Mutex::default(), notify: tokio::sync::Notify::new() })
}

#[cfg_attr(not(all(target_os = "macos", feature = "nsh-engine-drafts")), allow(dead_code))]
fn queue_auth(node: nsh_core::NodeId, page_id: f64, id: u64, url: String, realm: String, retry: bool) {
    let request_id = format!("auth-{}", unique_name());
    if let Ok(mut waiting) = auth().waiting.lock() {
        waiting.retain(|_, (waiting_node, _)| *waiting_node != node);
        waiting.insert(request_id.clone(), (node, id));
    }
    if let Ok(mut queue) = auth().queue.lock() {
        queue.push_back(
            json!({ "requestId": request_id, "webContentsId": page_id, "url": url, "realm": realm, "retry": retry }),
        );
        while queue.len() > 32 {
            queue.pop_front();
        }
    }
    auth().notify.notify_waiters();
}

fn agent_actions() -> &'static Mutex<HashMap<u64, (Option<String>, Option<std::time::Instant>)>> {
    static ACTIONS: OnceLock<Mutex<HashMap<u64, (Option<String>, Option<std::time::Instant>)>>> = OnceLock::new();
    ACTIONS.get_or_init(Mutex::default)
}

fn open_tabs() -> &'static Mutex<VecDeque<Value>> {
    static TABS: OnceLock<Mutex<VecDeque<Value>>> = OnceLock::new();
    TABS.get_or_init(Mutex::default)
}

/// The agent session acting on page `page_id`, within 5 s of its end
/// (Electron's `actingSession`): `Some(session)` while acting.
#[cfg_attr(not(all(target_os = "macos", feature = "nsh-engine-drafts")), allow(dead_code))]
fn acting_session(page_id: f64) -> Option<Option<String>> {
    let mut actions = agent_actions().lock().ok()?;
    let (session, ended) = actions.get(&page_id.to_bits())?.clone();
    if ended.is_some_and(|at| at.elapsed() >= Duration::from_secs(5)) {
        actions.remove(&page_id.to_bits());
        return None;
    }
    Some(session)
}

/// Electron's `browserPanelWindowOpenTarget`.
#[cfg_attr(not(all(target_os = "macos", feature = "nsh-engine-drafts")), allow(dead_code))]
fn window_open_target(url: &str, disposition: &str, has_post_body: bool, agent_acting: bool) -> &'static str {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return "deny";
    }
    if disposition == "new-window" {
        return if agent_acting && !has_post_body { "agent-tab" } else { "popup" };
    }
    if has_post_body {
        return "in-place";
    }
    match (disposition, agent_acting) {
        ("foreground-tab" | "background-tab", true) => "agent-tab",
        ("foreground-tab", false) => "tab",
        ("background-tab", false) => "background-tab",
        _ => "in-place",
    }
}

#[cfg_attr(not(all(target_os = "macos", feature = "nsh-engine-drafts")), allow(dead_code))]
fn queue_open_tab(page_id: f64, url: String, background: bool, referrer: String, session: Option<String>) {
    let mut request = json!({ "webContentsId": page_id, "url": url, "background": background });
    if !referrer.is_empty() {
        request["referrer"] = json!({ "url": referrer, "policy": "strict-origin-when-cross-origin" });
    }
    if let Some(session) = session {
        request["sessionId"] = json!(session);
    }
    if let Ok(mut queue) = open_tabs().lock() {
        queue.push_back(request);
        while queue.len() > 32 {
            queue.pop_front();
        }
    }
    auth().notify.notify_waiters();
}

fn allowed_partition(partition: &str) -> Result<(), String> {
    let space = partition.strip_prefix("openchamber-space-preview:");
    let ok = matches!(partition, "persist:openchamber-browser" | "persist:openchamber-browser-agent")
        || space
            .is_some_and(|id| id.len() == 12 && id.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()));
    if ok { Ok(()) } else { Err("Unsupported browser partition".into()) }
}

fn upload_root() -> Result<PathBuf, String> {
    let root = nsh_core::data_dir().ok_or("The app has no data folder")?.join(UPLOAD_FOLDER);
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    Ok(root)
}

fn prune(root: &Path) {
    static PRUNED: OnceLock<()> = OnceLock::new();
    PRUNED.get_or_init(|| {
        let cutoff = SystemTime::now() - UPLOAD_KEEP;
        for entry in std::fs::read_dir(root).into_iter().flatten().flatten() {
            let old = entry.metadata().and_then(|m| m.modified()).is_ok_and(|modified| modified < cutoff);
            if old {
                let _ = std::fs::remove_dir_all(entry.path());
            }
        }
    });
}

fn unique_name() -> String {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("{nanos:x}-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed))
}

fn base_name(name: &str) -> String {
    name.rsplit(['/', '\\']).next().unwrap_or_default().trim().to_owned()
}

fn decode_base64(text: &str) -> Option<Vec<u8>> {
    let value = |c: u8| -> Option<u32> {
        Some(match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            _ => return None,
        } as u32)
    };
    let bytes: Vec<u8> = text.bytes().filter(|b| !b.is_ascii_whitespace() && *b != b'=').collect();
    if bytes.len() % 4 == 1 {
        return None;
    }
    let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
    for chunk in bytes.chunks(4) {
        let mut n = 0u32;
        for (i, &c) in chunk.iter().enumerate() {
            n |= value(c)? << (18 - 6 * i);
        }
        out.push((n >> 16) as u8);
        if chunk.len() > 2 {
            out.push((n >> 8) as u8);
        }
        if chunk.len() > 3 {
            out.push(n as u8);
        }
    }
    Some(out)
}

#[cfg(target_os = "macos")]
pub(crate) use platform::window_picture;

#[cfg(target_os = "macos")]
mod platform {
    use std::ffi::c_void;

    use nsh_platform_macos::{
        objc2::{
            Encoding, MainThreadMarker, RefEncode, msg_send,
            rc::{Allocated, Retained},
            runtime::{AnyClass, AnyObject},
        },
        objc2_app_kit::{NSScreen, NSWindow},
        objc2_foundation::{NSPoint, NSRect, NSSize, NSString},
    };
    use serde_json::json;

    /// CoreGraphics' image, by reference only.
    #[repr(C)]
    struct CGImage {
        _private: [u8; 0],
    }

    // SAFETY: `CGImageRef` is `struct CGImage *`.
    unsafe impl RefEncode for CGImage {
        const ENCODING_REF: Encoding = Encoding::Pointer(&Encoding::Struct("CGImage", &[]));
    }

    type CreateImageFromArray = unsafe extern "C" fn(NSRect, *const c_void, u32) -> *mut CGImage;
    type CreateArray = unsafe extern "C" fn(*const c_void, *const *const c_void, isize, *const c_void) -> *const c_void;
    type Release = unsafe extern "C" fn(*const c_void);

    /// `kCGWindowImageBestResolution | kCGWindowImageBoundsIgnoreFraming`.
    const IMAGE_OPTIONS: u32 = (1 << 3) | 1;

    fn symbol<T>(name: &std::ffi::CStr) -> Option<T> {
        // SAFETY: `dlsym` with `RTLD_DEFAULT` only looks the name up.
        let found = unsafe { libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr()) };
        // SAFETY: the callers name CoreGraphics and CoreFoundation
        // functions of exactly `T`'s signature.
        (!found.is_null()).then(|| unsafe { std::mem::transmute_copy(&found) })
    }

    pub(super) fn capture_window(x: f64, y: f64, width: f64, height: f64) -> Result<String, String> {
        let mtm = MainThreadMarker::new().ok_or("Not on the main thread")?;
        let content = nsh_platform_macos::presenting_view(mtm).ok_or("Window is not available")?;
        let window = content.window().ok_or("Window is not available")?;
        let view = window.contentView().ok_or("Window is not available")?;
        let bounds = view.bounds();
        let x = x.min((bounds.size.width - 1.0).max(0.0));
        let y = y.min((bounds.size.height - 1.0).max(0.0));
        let width = width.min(bounds.size.width - x).max(1.0);
        let height = height.min(bounds.size.height - y).max(1.0);
        let top = if view.isFlipped() { y } else { bounds.size.height - y - height };
        let rect = view.convertRect_toView(NSRect::new(NSPoint::new(x, top), NSSize::new(width, height)), None);
        capture(&window, rect)
    }

    /// All of `window` with its frame.
    pub(crate) fn window_picture(window: &NSWindow) -> Result<String, String> {
        capture(window, NSRect::new(NSPoint::new(0.0, 0.0), window.frame().size))
    }

    /// `rect` (window coordinates) of `window`, as the window server shows
    /// it, encoded as JPEG.
    fn capture(window: &NSWindow, rect: NSRect) -> Result<String, String> {
        if !window.isVisible() || window.isMiniaturized() {
            return Err("Window is not visible".into());
        }
        let create: CreateImageFromArray =
            symbol(c"CGWindowListCreateImageFromArray").ok_or("This macOS cannot picture windows")?;
        let create_array: CreateArray = symbol(c"CFArrayCreate").ok_or("CoreFoundation is missing")?;
        let release: Release = symbol(c"CFRelease").ok_or("CoreFoundation is missing")?;
        let mtm = MainThreadMarker::from(window);
        let primary = NSScreen::screens(mtm).firstObject().ok_or("There is no screen")?.frame();
        let frame = window.convertRectToScreen(rect);
        let screen = NSRect::new(
            NSPoint::new(frame.origin.x, primary.size.height - frame.origin.y - frame.size.height),
            frame.size,
        );
        let id = window.windowNumber() as usize as *const c_void;
        // SAFETY: an array of one window number, no callbacks (the values
        // are numbers, as the function takes them); released below.
        let array = unsafe { create_array(std::ptr::null(), &id, 1, std::ptr::null()) };
        if array.is_null() {
            return Err("Cannot list the window".into());
        }
        // SAFETY: a rectangle, the window list and options; a +1 image or null.
        let image = unsafe { create(screen, array, IMAGE_OPTIONS) };
        // SAFETY: the array made above.
        unsafe { release(array) };
        if image.is_null() {
            return Err("The window server gave no picture".into());
        }
        let encoded = encode(image);
        // SAFETY: the +1 image the function returned.
        unsafe { release(image.cast_const().cast()) };
        encoded
    }

    fn encode(image: *mut CGImage) -> Result<String, String> {
        let class = AnyClass::get(c"NSBitmapImageRep").ok_or("AppKit is missing")?;
        // SAFETY: AppKit's documented NSBitmapImageRep and NSData API.
        unsafe {
            let alloc: Allocated<AnyObject> = msg_send![class, alloc];
            let rep: Option<Retained<AnyObject>> = msg_send![alloc, initWithCGImage: image.cast_const()];
            let rep = rep.ok_or("The picture could not be read")?;
            let width: isize = msg_send![&*rep, pixelsWide];
            let height: isize = msg_send![&*rep, pixelsHigh];
            let properties: Retained<AnyObject> =
                msg_send![AnyClass::get(c"NSDictionary").ok_or("Foundation is missing")?, dictionary];
            // NSBitmapImageFileTypeJPEG = 3.
            let data: Option<Retained<AnyObject>> =
                msg_send![&*rep, representationUsingType: 3usize, properties: &*properties];
            let data = data.ok_or("The picture could not be encoded")?;
            let base64: Retained<NSString> = msg_send![&*data, base64EncodedStringWithOptions: 0usize];
            Ok(json!({ "mime": "image/jpeg", "base64": base64.to_string(), "width": width, "height": height })
                .to_string())
        }
    }

    #[cfg(feature = "nsh-engine-drafts")]
    pub(super) fn capture_page(node: nsh_core::NodeId, send: super::CaptureSender) -> Result<(), String> {
        nsh_platform_macos::capture_web_view(node, move |result| {
            let _ = send.send(result);
        })
    }

    #[cfg(feature = "nsh-engine-drafts")]
    pub(super) fn evaluate_page(
        node: nsh_core::NodeId,
        world: &str,
        body: &str,
        send: super::EvaluateSender,
    ) -> Result<(), String> {
        nsh_platform_macos::evaluate_web_page(node, world, body, move |result| {
            let _ = send.send(result);
        })
    }

    #[cfg(feature = "nsh-engine-drafts")]
    pub(super) fn hard_reload_page(node: nsh_core::NodeId) -> Result<(), String> {
        nsh_platform_macos::reload_web_page_from_origin(node)
    }

    #[cfg(feature = "nsh-engine-drafts")]
    pub(super) fn set_page_zoom(node: nsh_core::NodeId, factor: f64) -> Result<(), String> {
        nsh_platform_macos::set_web_page_zoom(node, factor)
    }

    #[cfg(feature = "nsh-engine-drafts")]
    pub(super) fn inspect_page(node: nsh_core::NodeId) -> Result<(), String> {
        nsh_platform_macos::inspect_web_page(node)
    }

    #[cfg(feature = "nsh-engine-drafts")]
    pub(super) fn watch_open_windows(node: nsh_core::NodeId, page_id: f64, partition: String) -> Result<(), String> {
        use nsh_platform_macos::{WebOpenDecision, WebOpenRequest};
        let browsing = partition.starts_with("persist:openchamber-browser");
        nsh_platform_macos::on_web_open_window(
            node,
            std::rc::Rc::new(move |request: WebOpenRequest| {
                if !browsing {
                    return WebOpenDecision::InPlace;
                }
                let acting = super::acting_session(page_id);
                match super::window_open_target(
                    &request.url,
                    request.disposition,
                    request.has_post_body,
                    acting.is_some(),
                ) {
                    "agent-tab" => {
                        super::queue_open_tab(page_id, request.url, true, request.referrer, acting.flatten());
                        WebOpenDecision::Handled
                    }
                    "tab" | "background-tab" => {
                        let background = request.disposition == "background-tab";
                        super::queue_open_tab(page_id, request.url, background, request.referrer, None);
                        WebOpenDecision::Handled
                    }
                    "popup" => WebOpenDecision::Popup,
                    "in-place" => WebOpenDecision::InPlace,
                    _ => WebOpenDecision::Deny,
                }
            }),
        )
    }

    #[cfg(feature = "nsh-engine-drafts")]
    pub(super) fn restrict_space_previews() -> Result<(), String> {
        nsh_platform_macos::restrict_web_partitions_with_prefix("openchamber-space-preview:");
        Ok(())
    }

    #[cfg(feature = "nsh-engine-drafts")]
    pub(super) fn restrict_partition(
        partition: &str,
        allowed: &[String],
        send: tokio::sync::oneshot::Sender<Result<(), String>>,
    ) -> Result<(), String> {
        nsh_platform_macos::restrict_web_partition(partition, allowed, move |result| {
            let _ = send.send(result);
        })
    }

    #[cfg(feature = "nsh-engine-drafts")]
    pub(super) fn clear_partition(
        partition: &str,
        cookies: bool,
        cache: bool,
        send: tokio::sync::oneshot::Sender<bool>,
    ) -> Result<(), String> {
        nsh_platform_macos::clear_web_partition(partition, cookies, cache, move |cleared| {
            let _ = send.send(cleared);
        })
    }

    #[cfg(feature = "nsh-engine-drafts")]
    pub(super) fn watch_auth(node: nsh_core::NodeId, page_id: f64) -> Result<(), String> {
        nsh_platform_macos::on_web_auth_challenge(
            node,
            std::rc::Rc::new(move |challenge: nsh_platform_macos::WebAuthChallenge| {
                let default_port = if challenge.protocol == "https" { 443 } else { 80 };
                let host = if challenge.host.contains(':') { format!("[{}]", challenge.host) } else { challenge.host };
                let port = if challenge.port == default_port { String::new() } else { format!(":{}", challenge.port) };
                let url = format!("{}://{host}{port}/", challenge.protocol);
                super::queue_auth(node, page_id, challenge.id, url, challenge.realm, challenge.previous_failures > 0);
            }),
        )
    }

    #[cfg(feature = "nsh-engine-drafts")]
    pub(super) fn respond_auth(
        node: nsh_core::NodeId,
        id: u64,
        credentials: Option<(String, String)>,
    ) -> Result<bool, String> {
        nsh_platform_macos::respond_to_web_auth(node, id, credentials.as_ref().map(|(u, p)| (u.as_str(), p.as_str())))
    }

    #[cfg(feature = "nsh-engine-drafts")]
    pub(super) fn grant_files(
        node: nsh_core::NodeId,
        paths: Vec<std::path::PathBuf>,
        ttl: std::time::Duration,
    ) -> Result<(), String> {
        nsh_platform_macos::grant_web_file_choice(node, paths, ttl)
    }

    #[cfg(not(feature = "nsh-engine-drafts"))]
    pub(super) use super::unpatched::{
        capture_page, clear_partition, evaluate_page, grant_files, hard_reload_page, inspect_page, respond_auth,
        restrict_partition, restrict_space_previews, set_page_zoom, watch_auth, watch_open_windows,
    };
}

#[cfg(not(all(target_os = "macos", feature = "nsh-engine-drafts")))]
mod unpatched {
    const UNAVAILABLE: &str = "This build has no native browser operations";

    pub(super) fn restrict_space_previews() -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }

    pub(super) fn watch_open_windows(_: nsh_core::NodeId, _: f64, _: String) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }

    pub(super) fn restrict_partition(
        _: &str,
        _: &[String],
        _: tokio::sync::oneshot::Sender<Result<(), String>>,
    ) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }

    pub(super) fn evaluate_page(_: nsh_core::NodeId, _: &str, _: &str, _: super::EvaluateSender) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }

    pub(super) fn hard_reload_page(_: nsh_core::NodeId) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }

    pub(super) fn set_page_zoom(_: nsh_core::NodeId, _: f64) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }

    pub(super) fn inspect_page(_: nsh_core::NodeId) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }

    pub(super) fn capture_page(_: nsh_core::NodeId, _: super::CaptureSender) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }

    pub(super) fn clear_partition(
        _: &str,
        _: bool,
        _: bool,
        _: tokio::sync::oneshot::Sender<bool>,
    ) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }

    pub(super) fn watch_auth(_: nsh_core::NodeId, _: f64) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }

    pub(super) fn respond_auth(_: nsh_core::NodeId, _: u64, _: Option<(String, String)>) -> Result<bool, String> {
        Err(UNAVAILABLE.into())
    }

    pub(super) fn grant_files(
        _: nsh_core::NodeId,
        _: Vec<std::path::PathBuf>,
        _: std::time::Duration,
    ) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }
}

#[cfg(not(target_os = "macos"))]
mod platform {
    pub(super) use super::unpatched::{
        capture_page, clear_partition, evaluate_page, grant_files, hard_reload_page, inspect_page, respond_auth,
        restrict_partition, restrict_space_previews, set_page_zoom, watch_auth, watch_open_windows,
    };

    pub(super) fn capture_window(_: f64, _: f64, _: f64, _: f64) -> Result<String, String> {
        Err("Captures are not available on this platform yet".into())
    }
}

#[cfg(test)]
mod tests {
    use super::{allowed_partition, base_name, decode_base64};

    #[test]
    fn decodes_staged_files() {
        assert_eq!(decode_base64("aGk=").unwrap(), b"hi");
        assert_eq!(decode_base64("TWFu").unwrap(), b"Man");
        assert!(decode_base64("a").is_none());
        assert_eq!(base_name("../../etc/passwd"), "passwd");
        assert_eq!(base_name("C:\\x\\a.txt"), "a.txt");
    }

    #[test]
    fn opens_windows_as_electron() {
        use super::window_open_target as target;
        assert_eq!(target("https://a", "new-window", false, false), "popup");
        assert_eq!(target("https://a", "new-window", false, true), "agent-tab");
        assert_eq!(target("https://a", "foreground-tab", true, false), "in-place");
        assert_eq!(target("https://a", "background-tab", false, false), "background-tab");
        assert_eq!(target("javascript:x", "foreground-tab", false, false), "deny");
    }

    #[test]
    fn clears_only_browser_partitions() {
        assert!(allowed_partition("persist:openchamber-browser").is_ok());
        assert!(allowed_partition("openchamber-space-preview:0123456789ab").is_ok());
        assert!(allowed_partition("persist:other").is_err());
        assert!(allowed_partition("openchamber-space-preview:0123456789AB").is_err());
    }
}
