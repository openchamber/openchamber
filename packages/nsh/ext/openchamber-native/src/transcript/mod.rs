//! One session's transcript: the store (Rust owns messages and parts), the
//! source it reads (recorded fixtures now, the live data layer later), and
//! the views of part bodies that bind to it.

pub mod model;
pub mod source;
pub mod store;
pub mod stream_commit;
pub mod view;

use std::path::PathBuf;

use nsh_core::prelude::*;

pub use store::{MessageShell, PartShell, SessionShell, TranscriptChange};
pub use view::{PartImage, PartText, ToolDiff, ToolOutput};

use source::{FixtureSource, LiveSource};
use store::store;

/// Where the recorded fixtures are when `openFixture` names none:
/// `$OPENCHAMBER_NSH_FIXTURES`, else `~/.openchamber-nsh/fixtures/transcript`.
/// None, the bundled `transcript-small`, where the app has no such folder to
/// read: on iOS, Android and the web.
fn default_fixture_dir() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("OPENCHAMBER_NSH_FIXTURES") {
        return Some(PathBuf::from(dir));
    }
    if cfg!(any(target_os = "android", target_os = "ios", target_arch = "wasm32")) {
        return None;
    }
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    Some(home.join(".openchamber-nsh/fixtures/transcript"))
}

/// One session's messages and parts, kept in Rust. TSX reads their
/// structure and hears changes; part bodies stay here and reach the screen
/// through `PartText`, `ToolDiff` and `ToolOutput`.
#[module]
pub struct Transcript;

#[module]
impl Transcript {
    /// Opens the live session the data layer has open, with its history in
    /// the store; later changes arrive from the engine.
    pub fn open_live() -> Result<SessionShell, String> {
        let store = store();
        let mut store = store.borrow_mut();
        store.open(&LiveSource)?;
        store.session().ok_or_else(|| "no session".to_owned())
    }

    /// Opens the recorded fixtures in `dir` (the default fixtures when left
    /// out): the session, with its history in the store.
    pub fn open_fixture(dir: Option<String>) -> Result<SessionShell, String> {
        let dir = dir.map(PathBuf::from).or_else(default_fixture_dir);
        let source = FixtureSource::new(dir);
        let store = store();
        let mut store = store.borrow_mut();
        store.open(&source)?;
        store.session().ok_or_else(|| "no session".to_owned())
    }

    /// Every message of the open session, in order, without part bodies.
    pub fn messages() -> Vec<MessageShell> {
        store().borrow().messages()
    }

    /// Whether the session is working.
    pub fn busy() -> bool {
        store().borrow().busy()
    }

    /// Calls `listener` with each batch of structural changes: messages and
    /// parts that appear or move, the session starting or stopping. Text
    /// deltas are not among them.
    pub fn subscribe(#[args(changes)] listener: Callback<Vec<TranscriptChange>>) -> Stop {
        let id = store().borrow_mut().listen(listener);
        Stop::new(move || store().borrow_mut().unlisten(id))
    }

    /// Replays the recorded stream into the open session, at `speed` (1, as
    /// recorded, when left out).
    ///
    /// # Rust
    ///
    /// Taking `cx` runs it with the engine's reactive graph entered, where
    /// the replay task can be spawned.
    pub fn start_stream(dir: Option<String>, speed: Option<f64>, _cx: &mut ModuleCx) {
        let dir = dir.map(PathBuf::from).or_else(default_fixture_dir);
        let mut source = FixtureSource::new(dir);
        source.speed = speed.unwrap_or(1.0);
        store().borrow_mut().follow(&source);
    }

    /// Stops the replay.
    pub fn stop_stream(_cx: &mut ModuleCx) {
        store().borrow_mut().stop_following();
    }
}
