//! A file tool's change, as the React chat's tool row draws it with
//! `@pierre/diffs`: [`ToolDiff`] and the geometry it takes from the patch.

use nsh_base::{DiffIndicators, DiffInline, DiffLayout, DiffSeparator, DiffUnifiedNumbers, DiffViewClasses, DiffViewElement, DiffViewEvent, DiffViewStyles, diff_view, text_view::PartStyle, theme};
use nsh_core::element::{Style, StyleRefinement};
use nsh_core::prelude::*;
use serde_json::Value;

use super::model::ToolCall;
use super::store::{part_signals, with_part};
use super::view::token;

/// The props of [`ToolDiff`].
#[derive(Debug, Clone, PartialEq, Props)]
pub struct ToolBodyProps {
    /// The tool part whose body to show.
    pub part_id: Prop<SharedString>,
}

#[derive(Debug, Clone, PartialEq, Props)]
pub struct ToolDiffProps {
    pub part_id: Prop<SharedString>,
    pub file_index: Prop<Option<u32>>,
    #[prop(default = false)]
    pub split: Prop<bool>,
}

#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct ToolDiffFile {
    pub index: u32,
    pub path: SharedString,
    pub line: u32,
    pub deleted: bool,
    /// The patch, when it cannot be drawn as stored (too large, or not one well-formed change), or when only its
    /// own header can name the file.
    pub loose: Option<SharedString>,
}

/// React's `TOOL_DIFF_PREVIEW_MAX_LINES` and `TOOL_DIFF_PREVIEW_MAX_CHARS`.
fn is_oversized(patch: &str) -> bool {
    patch.lines().count() > 2_000 || patch.encode_utf16().count() > 256 * 1024
}

/// Whether the diff view draws all of `patch`: one file, and hunks whose lines are as many as their headers count.
fn is_well_formed(patch: &str) -> bool {
    let (mut files, mut hunks, mut old_left, mut new_left) = (0, 0, 0_u32, 0_u32);
    for line in patch.lines() {
        let (old, new) = match line.as_bytes().first() {
            Some(b'\\') => continue,
            _ if old_left == 0 && new_left == 0 => {
                if line.starts_with("@@") {
                    let Some(hunk) = hunk_header(line) else { return false };
                    (old_left, new_left) = (hunk.old_len, hunk.new_len);
                    hunks += 1;
                } else if hunks > 0 && !line.is_empty() || line.starts_with("*** ") {
                    return false;
                }
                files += u32::from(line.starts_with("diff --git "));
                continue;
            }
            Some(b' ') | None => (1, 1),
            Some(b'-') => (1, 0),
            Some(b'+') => (0, 1),
            _ => return false,
        };
        let (Some(old), Some(new)) = (old_left.checked_sub(old), new_left.checked_sub(new)) else { return false };
        (old_left, new_left) = (old, new);
    }
    files < 2 && hunks > 0 && old_left == 0 && new_left == 0
}

fn file_patch(file: &Value) -> Option<&str> {
    ["patch", "diff"].into_iter().find_map(|key| {
        let value = file.get(key)?;
        value.as_str().or_else(|| value.get("patch")?.as_str()).filter(|patch| !patch.trim().is_empty())
    })
}

pub(super) fn diff_files(part_id: &str) -> Vec<ToolDiffFile> {
    with_part(part_id, |part| part.tool.as_ref().map(files_of)).flatten().unwrap_or_default()
}

fn files_of(tool: &ToolCall) -> Vec<ToolDiffFile> {
    let file = |index: usize, path: &str, patch: &str, deleted: bool| ToolDiffFile {
        index: index as u32,
        path: SharedString::from(path.to_owned()),
        line: first_changed_line(patch),
        deleted,
        loose: (path.is_empty() || is_oversized(patch) || !is_well_formed(patch)).then(|| SharedString::from(patch.to_owned())),
    };
    let files: Vec<_> = tool.files().enumerate().filter_map(|(index, entry)| {
        let path = ["file", "movePath", "filePath", "relativePath"].into_iter()
            .find_map(|key| entry.get(key)?.as_str().filter(|path| !path.trim().is_empty()))
            .unwrap_or_default();
        let deleted = entry.get("status").and_then(Value::as_str) == Some("deleted")
            || entry.get("type").and_then(Value::as_str) == Some("delete");
        Some(file(index, path, file_patch(entry)?, deleted))
    }).collect();
    if files.is_empty() {
        return tool.patch().map(|patch| file(0, "", &patch, false)).into_iter().collect();
    }
    files
}

fn first_changed_line(patch: &str) -> u32 {
    let mut current = None;
    let mut first = None;
    for line in patch.lines() {
        if let Some(header) = line.strip_prefix("@@ ") {
            current = header.split_whitespace().nth(1)
                .and_then(|range| range.strip_prefix('+'))
                .and_then(|range| range.split(',').next()?.parse::<u32>().ok())
                .map(|line| line.max(1));
            first = first.or(current);
        } else if let Some(number) = current {
            match line.as_bytes().first() {
                Some(b'+' | b'-') => return number,
                Some(b' ') => current = Some(number.saturating_add(1)),
                _ => {}
            }
        }
    }
    first.unwrap_or(1)
}

/// Whether git names the file as new or deleted: React then draws one column, also side by side.
pub(crate) fn is_one_sided(patch: &str) -> bool {
    let mut header = patch.lines().take_while(|line| !line.starts_with("@@")).skip_while(|line| !line.starts_with("diff --git "));
    header.any(|line| line.starts_with("new file mode") || line.starts_with("deleted file mode"))
}

/// A hunk's header (`@@ -a,b +c,d @@`): its old start and length, its new
/// start and length.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Hunk {
    old_start: u32,
    old_len: u32,
    new_start: u32,
    new_len: u32,
}

fn hunks(patch: &str) -> Vec<Hunk> {
    patch.lines().filter_map(hunk_header).collect()
}

fn hunk_header(line: &str) -> Option<Hunk> {
    let range = |part: &str| -> Option<(u32, u32)> {
        let mut it = part.splitn(2, ',');
        let start = it.next()?.parse().ok()?;
        let len = it.next().map_or(Some(1), |l| l.parse().ok())?;
        Some((start, len))
    };
    let mut parts = line.strip_prefix("@@ ")?.split_whitespace();
    let (old_start, old_len) = range(parts.next()?.strip_prefix('-')?)?;
    let (new_start, new_len) = range(parts.next()?.strip_prefix('+')?)?;
    parts.next()?.starts_with("@@").then_some(Hunk { old_start, old_len, new_start, new_len })
}

/// The lines a separator collapses, as the React row counts them from the
/// patch alone: before the first hunk every line above it, between two the
/// lines from the end of one to the start of the next; after the last none
/// (the file's length is not in a patch).
fn separator_lines(hunks: &[Hunk], separator: &DiffSeparator) -> u32 {
    let gap = separator.gap as usize;
    if separator.last && gap >= hunks.len() {
        return 0;
    }
    match gap {
        0 => hunks.first().map_or(0, |h| h.old_start.saturating_sub(1)),
        g => match (hunks.get(g - 1), hunks.get(g)) {
            (Some(prev), Some(next)) => next.old_start.saturating_sub(prev.old_start + prev.old_len),
            _ => separator.lines,
        },
    }
}

/// The digits of a diff's largest line number.
fn number_digits(hunks: &[Hunk]) -> u32 {
    let last = hunks
        .iter()
        .map(|h| (h.old_start + h.old_len).max(h.new_start + h.new_len).saturating_sub(1))
        .max()
        .unwrap_or(1)
        .max(1);
    last.ilog10() + 1
}

/// A mono column at 12 pt: the advance of the fonts the React row and NSH
/// draw code in (Menlo, DejaVu Sans Mono: 0.602 em).
const COLUMN: f32 = 12.0 * 0.602_05;
/// A diff's rows: 20 pt lines, 24 pt separators.
const DIFF_LINE: f32 = 20.0;
const DIFF_SEPARATOR: f32 = 24.0;
/// The room above the first row and below the last (Pierre's code padding
/// in the React row).
const DIFF_PADDING: f32 = 8.0;

/// The height a diff of `patch` takes while no line wraps: its lines, a
/// separator before each hunk, and the padding.
fn diff_height(patch: &str) -> f32 {
    let lines = patch
        .lines()
        .filter(|line| {
            !line.starts_with("---") && !line.starts_with("+++") && !line.starts_with("diff ") && !line.starts_with("index ") && !line.starts_with("@@")
        })
        .filter(|line| matches!(line.chars().next(), Some(' ' | '+' | '-')))
        .count();
    let hunks = hunks(patch);
    let separators = hunks.len() - usize::from(hunks.first().is_some_and(starts_at_top));
    lines as f32 * DIFF_LINE + separators as f32 * DIFF_SEPARATOR + 2.0 * DIFF_PADDING
}

/// Whether a hunk starts at the file's first line on both sides: nothing
/// is hidden above it, so the React row (`@pierre/diffs`) has no separator
/// there.
fn starts_at_top(hunk: &Hunk) -> bool {
    hunk.old_start <= 1 && hunk.new_start <= 1
}

/// A collapsed run of unchanged lines, as `@pierre/diffs` names it in the
/// React row (`hunkSeparators: "line-info-basic"`): the label in 12 pt sans
/// (the theme's, not the diff's mono) in the line numbers' color, 8.8 pt
/// past where the code starts, on the diff's background. Nothing for a run
/// of none.
fn separator_label(lines: u32, start: f32) -> AnyElement {
    if lines == 0 {
        return view().into_element();
    }
    view()
        .flex_row()
        .items_center()
        .h_full()
        .pl(px(start))
        .bg(token("tool-diff-bg"))
        .child(
            text(format!("{lines} unmodified {}", if lines == 1 { "line" } else { "lines" }))
                .font_family(move || theme().font_sans.clone().unwrap_or_else(|| SharedString::from("sans-serif")))
                .text_size(px(12.0))
                .line_height(px(12.0))
                .text_color(token("tool-diff-number")),
        )
        .into_element()
}

/// The diff's colors as the React row's Pierre CSS mixes them from the
/// theme's diff colors (`theme/derived.json`): the gutter on the diff's
/// background, an added or deleted line's row and its gutter cell each a
/// step of the line's color, the changed words a wash of it, numbers in the
/// line's color.
fn diff_styles() -> DiffViewStyles {
    let style = |f: fn(StyleRefinement) -> StyleRefinement| Some(PartStyle::from(Style::from(f(StyleRefinement::default()))));
    let mut styles = DiffViewStyles::default();
    styles.gutter = style(|s| s.bg(token("tool-diff-bg")));
    styles.line_number = style(|s| s.text_color(token("tool-diff-number")));
    styles.line_number_added = style(|s| s.text_color(token("tool-diff-addition")));
    styles.line_number_deleted = style(|s| s.text_color(token("tool-diff-deletion")));
    styles.gutter_added = style(|s| s.bg(token("tool-diff-addition-gutter")).border_r(px(2.0)).border_color(token("tool-diff-bg")));
    styles.gutter_deleted = style(|s| s.bg(token("tool-diff-deletion-gutter")).border_r(px(2.0)).border_color(token("tool-diff-bg")));
    styles.gutter_filler = style(|s| s.bg(token("tool-diff-buffer-gutter")).border_r(px(2.0)).border_color(token("tool-diff-bg")));
    styles.filler = style(|s| s.bg(token("tool-diff-bg")));
    styles.side_old = style(|s| s.border_r(px(2.0)).border_color(token("tool-diff-bg")));
    styles.line_added = style(|s| s.bg(token("tool-diff-addition-row")));
    styles.line_deleted = style(|s| s.bg(token("tool-diff-deletion-row")));
    styles.word_added = style(|s| s.bg(token("tool-diff-addition-emphasis")));
    styles.word_deleted = style(|s| s.bg(token("tool-diff-deletion-emphasis")));
    styles
}

/// The stripes over the empty half of split rows, as Pierre's CSS draws them.
fn diff_classes() -> DiffViewClasses {
    let mut classes = DiffViewClasses::default();
    classes.filler = Some("bg-[repeating-linear-gradient(-45deg,transparent_0px,transparent_4.24px,var(--tool-diff-buffer)_4.24px,var(--tool-diff-buffer)_5.66px)]".into());
    classes
}

/// The patch of a tool part's file, or of the whole part.
pub(crate) fn stored_patch(part_id: &str, file_index: Option<u32>) -> Option<String> {
    with_part(part_id, |part| {
        let tool = part.tool.as_ref()?;
        let file = file_index.and_then(|index| tool.files().nth(index as usize).and_then(file_patch).map(str::to_owned));
        file.or_else(|| tool.patch().map(Into::into))
    }).flatten()
}

/// The lines hidden above each hunk.
pub(crate) fn hidden_lines(patch: &str) -> Vec<u32> {
    let hunks = hunks(patch);
    let mut separator = DiffSeparator::default();
    let mut above = |gap: usize| {
        separator.gap = gap as u32;
        separator_lines(&hunks, &separator)
    };
    (0..hunks.len()).map(&mut above).collect()
}

pub(crate) fn digits(patch: &str) -> u32 {
    number_digits(&hunks(patch))
}

/// A file tool's change as the React row draws it with `@pierre/diffs`:
/// unified, one number column padded 2ch before (the view's gutter holds two
/// digits at least, so 1ch before a single one) and 1ch + 2 after, code 1ch
/// past the gutter, no change indicators, 12 pt mono rows of 20 pt that
/// wrap, 24 pt separators only where lines are hidden, on the diff's
/// background with a 6 pt radius, as tall as its lines lay out. The row's
/// body scrolls it.
#[component]
pub fn ToolDiff(props: ToolDiffProps) -> impl IntoElement {
    let revision = computed(move || part_signals(&props.part_id.get()).map(|s| s.revision.get()));
    let patch = computed(move || {
        revision.get();
        stored_patch(&props.part_id.get(), props.file_index.get()).map(SharedString::from)
    });
    change(patch, props.split)
}

/// The props of [`PatchDiff`].
#[derive(Debug, Clone, PartialEq, Props)]
pub struct PatchDiffProps {
    /// A unified diff of one file.
    pub patch: Prop<SharedString>,
    #[prop(default = false)]
    pub split: Prop<bool>,
}

/// A change given as its patch, drawn as [`ToolDiff`] draws a stored one:
/// a reply's `diff` fence, or the file a Write was given.
#[component]
pub fn PatchDiff(props: PatchDiffProps) -> impl IntoElement {
    let patch = computed(move || Some(props.patch.get()));
    change(patch, props.split)
}

fn change(patch: Memo<Option<SharedString>>, split: Prop<bool>) -> DiffViewElement {
    let laid_out = signal(None::<Points>);
    let estimated = move || px(patch.get().map_or(0.0, |p| diff_height(&p)));
    let parsed = computed(move || patch.get().map(|p| hunks(&p)).unwrap_or_default());
    let one_sided = computed(move || patch.get().is_some_and(|p| is_one_sided(&p)));
    let number_end = COLUMN + 2.0;
    diff_view()
        .patch(move || patch.get())
        .layout(move || if split.get() && !one_sided.get() { DiffLayout::Split } else { DiffLayout::Unified })
        .unified_numbers(DiffUnifiedNumbers::One)
        .indicators(DiffIndicators::None)
        .inline(DiffInline::WordLine)
        .background(false)
        .number_padding_start(move || Some(if number_digits(&parsed.get()) < 2 { COLUMN } else { 2.0 * COLUMN }))
        .number_padding_end(Some(number_end))
        .text_padding(Some(COLUMN))
        .separator_height(Some(DIFF_SEPARATOR))
        .top_separator(false)
        .content_inset(EdgeInsets { top: px(DIFF_PADDING), bottom: px(DIFF_PADDING), ..Default::default() })
        .soft_wrap(true)
        .font_size(px(12.0))
        .line_height(px(DIFF_LINE))
        .classes(diff_classes())
        .styles(move || diff_styles())
        .render_separator(move |separator: &DiffSeparator| {
            let hunks = parsed.get_untracked();
            let digits = number_digits(&hunks) as f32;
            // The code starts after the gutter (2ch, the digits, 1ch + 2)
            // and its own 1ch; the React row's label starts 8.83 pt past
            // that (measured in both chat-render diff cases, 2 and 3 digits).
            let start = (2.0 + digits) * COLUMN + number_end + COLUMN + 8.83;
            separator_label(separator_lines(&hunks, separator), start)
        })
        .rounded(px(6.0))
        .bg(token("tool-diff-bg"))
        .overflow_hidden()
        .on_scroll(move |event: &DiffViewEvent| {
            if let DiffViewEvent::Scroll(_, content, _) = event {
                laid_out.set(Some(content.height));
            }
        })
        .h(move || laid_out.get().unwrap_or_else(estimated))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_hunk_at_the_first_line_has_no_separator_above_it() {
        let top = "@@ -1,2 +1,3 @@\n a\n+b\n c\n";
        assert_eq!(diff_height(top), 3.0 * DIFF_LINE + 2.0 * DIFF_PADDING);
        let later = "@@ -5,2 +5,3 @@\n a\n+b\n c\n";
        assert_eq!(diff_height(later), 3.0 * DIFF_LINE + DIFF_SEPARATOR + 2.0 * DIFF_PADDING);
        let both = "@@ -1,2 +1,2 @@\n a\n-b\n+c\n@@ -9,1 +9,1 @@\n-d\n+e\n";
        assert_eq!(diff_height(both), 5.0 * DIFF_LINE + DIFF_SEPARATOR + 2.0 * DIFF_PADDING);
    }

    #[test]
    fn a_patch_over_reacts_limits_is_oversized() {
        assert!(!is_oversized(&"+a\n".repeat(2_000)));
        assert!(is_oversized(&"+a\n".repeat(2_001)));
        assert!(!is_oversized(&"é".repeat(256 * 1024)));
        assert!(is_oversized(&"é".repeat(256 * 1024 + 1)));
    }

    #[test]
    fn only_git_headers_make_a_patch_one_sided() {
        assert!(is_one_sided("diff --git a/x b/x\nnew file mode 100644\n--- /dev/null\n+++ b/x\n@@ -0,0 +1 @@\n+a\n"));
        assert!(is_one_sided("diff --git a/x b/x\ndeleted file mode 100644\n--- a/x\n+++ /dev/null\n@@ -1 +0,0 @@\n-a\n"));
        assert!(!is_one_sided("--- /dev/null\n+++ b/x\n@@ -0,0 +1 @@\n+a\n"));
        assert!(!is_one_sided("diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1,2 @@\n a\n+new file mode\n"));
    }

    #[test]
    fn only_one_file_whose_hunks_count_their_lines_is_well_formed() {
        for patch in [
            "--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@ fn a\n same\n-old\n+new\n",
            "diff --git a/x b/x\nindex 1..2\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n\\ No newline at end of file\n+new\n@@ -9 +9 @@\n-b\n+c",
            "@@ -1,3 +1,3 @@\n-old\n+new\n \n \n",
        ] {
            assert!(is_well_formed(patch), "{patch}");
        }
        for patch in [
            "Unexpected output",
            "@@ -1,3 +1,3 @@\n-old\n+new\n",
            "@@ -1 +1 @@\n-old\n+new\n+more\n",
            "@@ -1,2 +1,2 @@\nsame\n-old\n+new\n",
            "@@ -4,3 +4,3 @@\n x\n-old\n+new\n\t\n",
            "diff --git a/x b/x\nold mode 1\nnew mode 2\ndiff --git a/y b/y\n--- a/y\n+++ b/y\n@@ -1 +1 @@\n-a\n+b\n",
            "@@ \u{e9} @@\n-old\n",
            "--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n--- a/y\n+++ b/y\n@@ -1 +1 @@\n-a\n+b\n",
            "*** Begin Patch\n*** Update File: x\n@@ -1 +1 @@\n-a\n+b\n",
        ] {
            assert!(!is_well_formed(patch), "{patch}");
        }
    }

    #[test]
    fn a_patch_without_files_is_one_file_and_each_file_has_its_own_limit() {
        let tool = |metadata: Value| ToolCall {
            call_id: String::new(),
            name: "edit".to_owned(),
            status: super::super::model::ToolStatus::Completed,
            input: Value::Null,
            pending_raw: None,
            metadata,
        };
        let large = format!("@@ -1 +1,2001 @@\n{}", "+a\n".repeat(2_001));
        let alone = files_of(&tool(serde_json::json!({ "diff": large })));
        assert_eq!(alone.len(), 1);
        assert!(alone[0].path.is_empty() && alone[0].loose.is_some());
        let named_by_its_header = "--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n";
        assert!(files_of(&tool(serde_json::json!({ "diff": named_by_its_header })))[0].loose.is_some());
        let two = files_of(&tool(serde_json::json!({ "files": [
            { "file": "a", "patch": large }, { "file": "b", "patch": "@@ -1 +1 @@\n-a\n+b\n" },
        ] })));
        assert_eq!(two.iter().map(|file| file.loose.is_some()).collect::<Vec<_>>(), [true, false]);
        assert!(files_of(&tool(Value::Null)).is_empty());
    }

    #[test]
    fn the_first_change_follows_leading_context_and_clamps_deleted_files() {
        assert_eq!(first_changed_line("@@ -5,2 +5,2 @@\n same\n-old\n+new"), 6);
        assert_eq!(first_changed_line("@@ -1 +0,0 @@\n-old"), 1);
    }
}
