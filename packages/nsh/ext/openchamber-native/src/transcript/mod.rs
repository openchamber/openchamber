//! One session's transcript: the store (Rust owns messages and parts), the
//! source it reads (recorded fixtures now, the live data layer later), and
//! the views of part bodies that bind to it.

pub mod image_rows;
pub mod link_chips;
pub mod model;
pub mod part_links;
pub mod prompt_text;
pub mod reply_command;
pub mod shown_stream;
pub mod shown_text;
pub mod source;
pub mod store;
pub mod stream_commit;
pub mod terminal_output;
pub mod tool_diff;
pub mod ui_blocks;
pub mod view;

use std::path::PathBuf;

use nsh_core::prelude::*;

pub use link_chips::PartLinkChip;
pub use part_links::{LinkIcons, PartLink, PartLinkPress};
pub use prompt_text::PendingText;
pub use store::{MessageShell, PartShell, PromptText, SessionShell, TranscriptChange};
pub use tool_diff::{PatchDiff, ToolDiff};
pub use reply_command::{PartReplyCommandCompletion, PartReplyCommandNote, PartReplyCommandRun};
pub use shown_stream::{PartShownText, PartTextBlock};
pub use shown_text::PartTextQuery;
pub use ui_blocks::PartUiBlock;
pub use view::{PartImage, PartText, ToolOutput};

use crate::sync::Place;
use source::{FixtureSource, LiveSource, SideSource};
use store::{Slot, store, store_of};

/// Where the recorded fixtures are when `openFixture` names none:
/// `$OPENCHAMBER_NSH_FIXTURES`, else `~/.openchamber-nsh/fixtures/transcript`.
fn default_fixture_dir() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("OPENCHAMBER_NSH_FIXTURES") {
        return Some(PathBuf::from(dir));
    }
    if cfg!(any(target_os = "android", target_os = "ios")) {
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
        store::open_in(Slot::Main, &LiveSource)
    }

    /// Opens the side session the data layer follows (`Data.followSide`) in the
    /// side panel or, without `in_panel`, in the /btw panel, with its history;
    /// later changes arrive from the engine. The other stores are untouched.
    pub fn open_side(in_panel: bool) -> Result<SessionShell, String> {
        let place = Place::of(in_panel);
        store::open_in(Slot::Side(place), &SideSource(place))
    }

    /// Brings the text of the parts that views kept from an earlier visit still
    /// read up to what the last `open_*` loaded. Call it right after opening.
    pub fn refresh_kept(_cx: &mut ModuleCx) {
        store::write_opened();
    }

    /// Every message of the side session, in order, without part bodies.
    pub fn side_messages(in_panel: bool) -> Vec<MessageShell> {
        store_of(Slot::Side(Place::of(in_panel))).borrow().messages()
    }

    /// Whether the side session is working.
    pub fn side_busy(in_panel: bool) -> bool {
        store_of(Slot::Side(Place::of(in_panel))).borrow().busy()
    }

    /// `subscribe` for the side session's store.
    pub fn subscribe_side(in_panel: bool, #[args(changes)] listener: Callback<Vec<TranscriptChange>>) -> Stop {
        let store = store_of(Slot::Side(Place::of(in_panel)));
        let id = store.borrow_mut().listen(listener);
        Stop::new(move || store.borrow_mut().unlisten(id))
    }

    /// Empties a side session's store.
    pub fn close_side(in_panel: bool) {
        store::close_in(Slot::Side(Place::of(in_panel)));
    }

    /// Opens the recorded fixtures in `dir` (the default fixtures when left
    /// out): the session, with its history in the store.
    pub fn open_fixture(dir: Option<String>) -> Result<SessionShell, String> {
        let dir = dir.map(PathBuf::from).or_else(default_fixture_dir);
        let source = FixtureSource::new(dir);
        store::open_in(Slot::Main, &source)
    }

    /// Every message of the open session, in order, without part bodies.
    pub fn messages() -> Vec<MessageShell> {
        store().borrow().messages()
    }

    /// The whole text of every shown prompt of the open session, in order.
    pub fn prompt_texts() -> Vec<PromptText> {
        store().borrow().prompt_texts()
    }

    /// The attached file `part_id` as a `data:` address, for its preview.
    /// None for a file the message names by its place only.
    pub fn file_url(part_id: SharedString) -> Option<String> {
        view::attached_url(&part_id)
    }

    /// Final assistant text that may contain a generated result card.
    pub fn finalized_result_source(part_id: SharedString) -> Option<String> {
        store::with_part(&part_id, |part| {
            if part.live || part.ended.is_none() || !matches!(part.kind, model::PartKind::Text | model::PartKind::Reasoning) {
                return None;
            }
            let text = part.text.trim();
            (text.starts_with('{') || text.starts_with("```")).then(|| text.to_owned())
        }).flatten()
    }

    /// A text part's Markdown source, for the UI blocks TSX reads out of a
    /// reply that a lead's Chat shows only in part.
    pub fn part_source(part_id: SharedString) -> Option<String> {
        store::with_part(&part_id, |part| (part.kind == model::PartKind::Text).then(|| part.text.clone())).flatten()
    }

    /// The inline code of a settled text part, each once, in reading order,
    /// outside links and code blocks: the code TSX checks for file names.
    /// None while the part streams.
    pub fn inline_codes(part_id: SharedString) -> Vec<String> {
        view::inline_codes(&part_id)
    }

    /// The links of a settled text part, each once, in reading order, for TSX
    /// to check which open a file. None while the part streams.
    pub fn links(part_id: SharedString) -> Vec<PartLink> {
        view::links(&part_id)
    }

    /// How many matches of a search's `terms` the text part shows, drawn
    /// or not. A prompt's `skills` show as chips, which are not searched.
    pub fn count_matches(part_id: SharedString, terms: Vec<SharedString>, skills: Vec<SharedString>) -> u32 {
        view::count_matches(&part_id, terms, skills)
    }

    /// The text an answer's text part shows, as `PartText`'s
    /// `highlights` count in it. Empty for an unknown part.
    pub fn part_text(part_id: SharedString) -> PartShownText {
        view::part_shown_text(&part_id)
    }

    /// The run of the reply command `command` in reply message
    /// `reply_message_id` of session `session_id`, open or beside it (React's `findReplyCommandRun`): the newest note
    /// naming it, its shell row and completion, and whether the agent
    /// already continued from it. None while no shell row exists.
    pub fn reply_command_run(session_id: SharedString, reply_message_id: SharedString, command: SharedString, extras: SharedString) -> Option<PartReplyCommandRun> {
        Slot::ALL.into_iter().find_map(|slot| {
            let store = store_of(slot);
            let store = store.borrow();
            store.shows(&session_id).then(|| reply_command::find(&store, &reply_message_id, &command, &extras)).flatten()
        })
    }

    /// A command's output as a terminal drew it (React's
    /// `renderTerminalOutput`).
    pub fn render_terminal_output(raw: SharedString) -> String {
        terminal_output::render(&raw).into_owned()
    }

    /// A tool part's call as the server sent it, `{"callID": …, "status": …,
    /// "input": …, "metadata": …}` as JSON, for the activity summary
    /// packages/ui computes from them (changed files, renames, whether a diff
    /// is complete, an execute's script calls) and for answers that name the
    /// call (a rendered page's); `None` for a part that is not a tool or not
    /// in the store.
    pub fn tool_state(part_id: SharedString) -> Option<String> {
        let tool = store::part(&part_id)?.tool?;
        Some(serde_json::json!({ "callID": tool.call_id, "status": tool.status.name(), "input": tool.input, "raw": tool.pending_raw, "metadata": tool.metadata }).to_string())
    }

    /// The full command for an expanded shell row, including multiple lines.
    pub fn shell_command(part_id: SharedString) -> Option<String> {
        store::with_part(&part_id, |part| {
            part.tool.as_ref()?.input.get("command")?.as_str().map(str::to_owned)
        }).flatten()
    }

    /// Copy is available only for settled tool output with something to copy.
    pub fn has_copyable_tool_output(part_id: SharedString) -> bool {
        store::with_part(&part_id, |part| part.tool.is_some() && !part.live && !part.text.trim().is_empty())
            .unwrap_or_default()
    }

    /// Read the current output on Copy, keeping it out of the JS row state.
    pub fn copyable_tool_output(part_id: SharedString) -> Option<String> {
        store::with_part(&part_id, |part| {
            (part.tool.is_some() && !part.live && !part.text.trim().is_empty()).then(|| part.text.clone())
        }).flatten()
    }

    /// File targets for an expanded Apply Patch body. Patch text stays in Rust.
    pub fn diff_files(part_id: SharedString) -> Vec<tool_diff::ToolDiffFile> {
        tool_diff::diff_files(&part_id)
    }

    /// Whether the session is working.
    pub fn busy() -> bool {
        store().borrow().busy()
    }

    /// Calls `listener` with each batch of structural changes: messages and
    /// parts that appear or move, the session starting or stopping. Text
    /// deltas are not among them.
    pub fn subscribe(#[args(changes)] listener: Callback<Vec<TranscriptChange>>) -> Stop {
        let store = store();
        let id = store.borrow_mut().listen(listener);
        Stop::new(move || store.borrow_mut().unlisten(id))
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
