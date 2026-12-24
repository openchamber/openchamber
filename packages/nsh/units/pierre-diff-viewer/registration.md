# pierre-diff-viewer registration

The codemod could not draft this unit (`React.forwardRef`, the `@pierre/diffs` web component); it was written by hand and registered nowhere, so every line below is new.

## packages/nsh/harness/Harness.tsx

```tsx
import { PierreDiffViewerFixture } from "./fixtures/pierre-diff-viewer";
  ["pierre-diff-viewer", PierreDiffViewerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { PierreDiffViewerFixture } from "./pierre-diff-viewer";
  ["pierre-diff-viewer", PierreDiffViewerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/PierreDiffViewer.tsx": {
      "module": "src/ui/pierre-diff-viewer.tsx",
      "exports": {
        "PierreDiffViewer": "PierreDiffViewer"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| PierreDiffViewer | `components/views/PierreDiffViewer.tsx` | `src/ui/pierre-diff-viewer.tsx`, `src/ui/pierre-diff-viewer.model.ts` | NSH's `DiffView` draws the diff: React's tokens (`set_code_syntax`), change marks within a line, its own rows in view, horizontal scroll and wrapping. A partial `FileDiffMetadata` becomes a patch (`diffPatch`), everything else the two texts, so gaps expand in place. *pierre-diff-viewer registration* lists what is ported and held. |
```

## Ported onto `DiffView`

- Syntax colours, the same tokenizer as the chat's tool diffs; plain text above 500 000 characters, as React stops highlighting.
- Unified (one number column, `0006`) and split, wrap, horizontal scroll, the `diff-*` colour tokens of the native tool diff.
- Changed words as Pierre's `word-line` (`wordLine`, patch `0021`): one run from a line's first change to its last. The pinned CLI's `DiffInline` type does not list the mode, so the viewer asserts it. The run has square corners, React's have a 3 px radius.
- Pierre's 2 px gap after the numbers and between the sides, and the striped empty halves (`gutterFiller`, `filler` and `sideOld`, patch `0023`). A new or deleted file stays in one column side by side.
- Tokens in `theme/derived.json`: `diff-buffer` (stripes), `diff-buffer-gutter` and `diff-context` (the row with "Show lines below").
- Gaps of a full diff: up and down by 20 lines, "N unmodified lines" for both, "Expand all"; a gap of 20 lines or fewer opens whole. Pierre's "up" grows from the hunk above, `DiffView`'s from the hunk below, so the two are swapped.
- Gaps of a partial diff: `onExpandContextRequest` with the hunk's `additionStart`, a spinner while `contextLoading`, "Show lines below" as an annotation under the last line. `pendingContextExpansion` opens the same gap once the full diff arrives. The entry associates the request with its file and revision because an edit can give the same line number to a different hunk.
- Hunk actions: on the change that holds the anchor's line, revealed while the pointer is over the hunk's lines (`onMouseMove` against `hunkBounds`). React centres them on the last changed line, `DiffView` puts them at the top of the change.
- `scrollToLine`: maps a file line to the native view's side and index (a partial patch counts only the lines it carries). `scrollToPosition` opens collapsed context, accounts for wrapped lines and comments, and reveals the current match's columns. The synchronous handle returns `false` while the native request is in flight or the line is still hidden; callers retry.
- `setFindHighlights` marks exact UTF-16 ranges and distinguishes the current match. Comment selection remains a separate line selection.
- An inline view uses `onScroll.contentSize.height` to size itself. Navigation waits for that height to be laid out so the surrounding `Scroll` can reveal the target. The engine windows the rows against that outer viewport; `onScroll` and the ref's offset methods describe only the diff's own scroll.
- `hideWhitespace` (`ignoreWhitespace`, or `hideWhitespaceChanges` over a partial diff) and its whitespace-only message.

- Comments: a press on a line or its number, a drag or Shift-press over the numbers, or the `+` in the gutter opens the field under the last line; pressing the same line again closes it while it is empty. Saved comments and review threads sit under their lines with edit and delete. The `DiffCommentsContext` host (`src/app/comments/diff-comments-host.ts`) runs packages/ui's own `useInlineCommentController` through `useDiffComments`, so the draft's target, anchor and storage are React's. Without a host (fixtures) comments are off.

## Held

| What | Why |
| --- | --- |
| `onFindWordRequest` | `onLineNumberPress` reports a line, not the character pressed |
| Comments: what the port lacks | A drag over the code selects text, React's selects lines (drag the line numbers instead). With an unsaved comment a press on another line number does nothing; React drops the text. Phone Return always adds a line. Review threads need `ChangeRequestReviewContext` provided to the hooks, which nothing does yet |
| One `DiffView` for the whole stacked list | Does not fit. Several files are possible only as a `patch`, where a gap never expands in place and any file's new text parses the whole patch again and drops the selection. A file header is exactly one line tall and never sticks; a file with no changed lines (loading, error, Render anyway, image, submodule) has no place for its content; `layout` is one for the view while React keeps it per file; an annotation's and a selection's line counts over all the files, with no file named |
| `suspended` | Ignored, as before |

## Fixture notes

The React reference draws inside Pierre's shadow root, so only each state's root carries a test ID there; the comparison holds the root boxes. The `gaps` state calls the handle after mount. It marks line 20 and retries navigation to lines below the last hunk until it answers `true`. The NSH fixture also checks current and secondary marks on the same line.

## Fix pass

- New states in both fixtures: `pierre-diff-viewer-whitespace-mixed` (whitespace hidden in a file with a real change too: the body, not the message), `pierre-diff-viewer-identical` (no hunks), `pierre-diff-viewer-hunk-actions` (hunk actions at an anchor, revealed on hover; React's `DiffHunkActions` with the same anchors and a "Revert" button in each fixture).
- interactions.json: hover over the hunk-actions state's root, which both fixtures can reach. The gap press stays reachable in NSH only: React draws its gaps inside Pierre's shadow root, where the fixture cannot set test IDs.
- Behavior test: real changes kept under hidden whitespace, identical files, the hunk action hidden until hover and its press; the layout comparison must compare at least one node.
- React's only test among this module's parts (`pierreDiff/useDiffAnnotations.test.tsx`) is about the comment field's focus, part of the comment overlays that are not ported (see the DOCUMENTATION row).

## Unadmitted modules used

`src/app/comments/inline-comments-host.ts` and `src/ported/components/views/pierreDiff/useDiffComments.ts` import `components/comments/useInlineCommentController.ts`, and the second `components/review/useChangeRequestReview.ts` and `lib/diff/selectedDiffLines.ts`, which wait for the admission sweep; the first also reaches the sync layer's hot modules through `hooks/useEffectiveDirectory.ts`.
