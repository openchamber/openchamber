//! A tool's output and changes for the page's own elements
//! (`src/web/page/pieces/chat.md`): what `ToolOutput`, `ToolDiff` and
//! `PatchDiff` draw, as data.

use std::cell::RefCell;
use std::collections::HashMap;
use std::ops::Range;

use nsh_base::{DiffInline, DiffLayout, PatchCell, PatchRow, patch_rows};
use nsh_core::element::{Owner, create_root};
use nsh_core::prelude::*;
use serde_json::{Value, json};

use crate::highlight::{self, Runs};
use crate::page_markdown::lines;
use crate::transcript::store::part_signals;
use crate::transcript::{tool_diff, view};

/// A tool's output as it is now.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PageOutput {
    pub text: SharedString,
    /// `[length, token type, ...]` in UTF-16 units; None while it runs and
    /// for an output without a language.
    pub runs: Option<Vec<u32>>,
}

thread_local! {
    static WATCHES: RefCell<HashMap<u32, Owner>> = RefCell::default();
}

/// A line's runs, cut where its changed words start and end:
/// `[length, token type, changed, ...]`.
fn marked(runs: &[usize], text: &str, changed: &[Range<usize>]) -> Vec<usize> {
    let units = |to: usize| text.get(..to).map_or(0, |part| part.encode_utf16().count());
    let changed: Vec<_> = changed.iter().map(|range| units(range.start)..units(range.end)).collect();
    let mut out = Vec::with_capacity(runs.len() * 2);
    let mut at = 0;
    for run in runs.chunks_exact(2) {
        let end = at + run[0];
        while at < end {
            let inside = changed.iter().any(|range| range.contains(&at));
            let next = changed.iter().flat_map(|range| [range.start, range.end]).filter(|edge| *edge > at).min().unwrap_or(end).min(end);
            out.extend([next - at, run[1], usize::from(inside)]);
            at = next;
        }
    }
    out
}

fn side_runs(rows: &[PatchRow], language: u8, side: impl Fn(&PatchRow) -> Option<&PatchCell>) -> Vec<Vec<usize>> {
    let code = rows.iter().filter_map(&side).map(|cell| cell.text.as_str()).collect::<Vec<_>>().join("\n");
    lines(&code, &highlight::highlight(language, &code, Runs::Diff).unwrap_or_default())
}

fn diff_json(patch: &str, split: bool) -> String {
    let layout = if split && !tool_diff::is_one_sided(patch) { DiffLayout::Split } else { DiffLayout::Unified };
    let (rows, path) = patch_rows(patch, layout, DiffInline::WordLine);
    let language = highlight::named_language(path.as_deref().unwrap_or("text"));
    fn old(row: &PatchRow) -> Option<&PatchCell> {
        match row {
            PatchRow::Line { old, .. } => old.as_ref(),
            PatchRow::Separator { .. } => None,
        }
    }
    fn new(row: &PatchRow) -> Option<&PatchCell> {
        match row {
            PatchRow::Line { new, .. } => new.as_ref(),
            PatchRow::Separator { .. } => None,
        }
    }
    let mut old_runs = side_runs(&rows, language, old).into_iter();
    let mut new_runs = side_runs(&rows, language, new).into_iter();
    let cell = |cell: Option<&PatchCell>, runs: &mut dyn Iterator<Item = Vec<usize>>| {
        cell.map(|cell| json!({ "number": cell.number, "text": cell.text, "runs": marked(&runs.next().unwrap_or_default(), &cell.text, &cell.changed) }))
    };
    let hidden = tool_diff::hidden_lines(patch);
    let shown: Vec<Value> = rows
        .iter()
        .map(|row| match row {
            PatchRow::Separator { hunk } => json!({ "hidden": hidden.get(*hunk as usize) }),
            PatchRow::Line { old, new, same } => json!({ "old": cell(old.as_ref(), &mut old_runs), "new": cell(new.as_ref(), &mut new_runs), "same": same }),
        })
        .collect();
    json!({ "split": layout == DiffLayout::Split, "digits": tool_diff::digits(patch), "rows": shown }).to_string()
}

#[module]
pub struct ChatPages;

#[module]
impl ChatPages {
    /// Calls `listener` with whether the part still runs, soon and each time
    /// its output or change may differ, until `unwatchTool` of the same `watch`.
    pub fn watch_tool(watch: u32, part_id: SharedString, #[args(running)] listener: Callback<bool>, _cx: &mut ModuleCx) {
        let (owner, ()) = create_root(|| {
            effect(move || {
                let mut running = false;
                if let Some(signals) = part_signals(&part_id) {
                    signals.text.with(|_| ());
                    running = signals.live.get();
                    signals.revision.get();
                }
                listener.post(running);
            });
        });
        WATCHES.with_borrow_mut(|watches| watches.insert(watch, owner));
    }

    pub fn unwatch_tool(watch: u32, _cx: &mut ModuleCx) {
        let owner = WATCHES.with_borrow_mut(|watches| watches.remove(&watch));
        if let Some(owner) = owner {
            owner.dispose();
        }
    }

    /// What `ToolOutput` shows; `plain` leaves out the last line break.
    pub fn output(part_id: SharedString, language: Option<SharedString>, plain: bool) -> PageOutput {
        let Some((text, live)) = view::shown_output(&part_id, plain) else { return PageOutput::default() };
        let tokens = language.filter(|_| !live).and_then(|language| {
            highlight::highlight(highlight::language_id(&language.to_lowercase()), &text, Runs::Html)
        });
        let runs = tokens.map(|tokens| {
            let mut runs = Vec::with_capacity(tokens.len() * 2);
            let mut done = 0;
            let mut put = |from: usize, to: usize, kind: u8| {
                if let Some(part) = text.get(from..to).filter(|part| !part.is_empty()) {
                    runs.extend([part.encode_utf16().count() as u32, u32::from(kind)]);
                }
            };
            for (range, kind) in tokens.iter() {
                put(done, range.start, 0);
                put(range.start.max(done), range.end, *kind);
                done = done.max(range.end);
            }
            put(done, text.len(), 0);
            runs
        });
        PageOutput { text: text.into(), runs }
    }

    /// The patch `ToolDiff` shows.
    pub fn patch(part_id: SharedString, file_index: Option<u32>) -> Option<String> {
        tool_diff::stored_patch(&part_id, file_index)
    }

    /// The rows of `patch`, as JSON (`Diff` in `src/web/page/chat/diff.ts`).
    pub fn diff(patch: String, split: bool) -> String {
        diff_json(&patch, split)
    }

    /// The picture `PartImage` shows; empty without one.
    pub fn image(part_id: SharedString) -> String {
        view::file_url(&part_id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PATCH: &str = "--- a/x.txt\n+++ b/x.txt\n@@ -3,3 +3,4 @@\n a\n-é one\n+é two\n+c\n b\n@@ -20,1 +21,1 @@\n-d\n+e\n";

    #[test]
    fn runs_are_cut_where_changed_words_start_and_end() {
        assert_eq!(marked(&[3, 1, 4, 2], "é😀 abc", &[7..9]), vec![3, 1, 0, 1, 2, 0, 2, 2, 1, 1, 2, 0]);
        assert_eq!(marked(&[2, 5], "ab", &[]), vec![2, 5, 0]);
    }

    #[test]
    fn a_diff_counts_what_each_separator_hides() {
        let diff: Value = serde_json::from_str(&diff_json(PATCH, false)).expect("JSON");
        assert_eq!((&diff["split"], &diff["digits"]), (&json!(false), &json!(2)));
        assert_eq!(diff["rows"][0], json!({ "hidden": 2 }));
        assert_eq!(diff["rows"][6], json!({ "hidden": 14 }));
        assert_eq!(diff["rows"][2]["old"]["number"], json!(4));
        assert!(diff["rows"][2]["new"].is_null());
    }

    #[test]
    fn a_new_file_is_one_column_also_side_by_side() {
        let new = "diff --git a/x b/x\nnew file mode 100644\n--- /dev/null\n+++ b/x\n@@ -0,0 +1 @@\n+a\n";
        let split = |patch: &str| serde_json::from_str::<Value>(&diff_json(patch, true)).expect("JSON")["split"].clone();
        assert_eq!((split(new), split(PATCH)), (json!(false), json!(true)));
    }
}
