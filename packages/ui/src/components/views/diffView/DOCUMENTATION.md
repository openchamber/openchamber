# Changes view modules

## Ownership

`DiffView.tsx` owns the retained view state and composes its hooks, content
states, file list and toolbar actions. This folder owns the comparison,
refresh, navigation, selection, viewport, mounting, tree sizing and find
mechanics, the toolbar's fit and options menu, and the per-file entry. The public
`DiffView` and `MultiFileDiffEntry` exports remain at the original import path.
Pierre rendering, comparison transports, file-tree rows and find mechanics
remain in their existing neighbouring modules.

## Invariants

- Hunk mutations require live working-tree or index data. Turn snapshots and
  comparison ranges never authorize stage or discard actions.
- A changed-file chip under an older reply carries its user-turn ID into
  Changes; the newest reply's chip opens Last turn itself. A selected turn stays
  scoped to its session, directory and user message after the navigation
  request is consumed; choosing a scope in the picker resets it. Last turn
  always means, and counts, the latest turn. A new range never displays the
  previous turn's diffs or fetch error.
- A live diff's refresh revision includes changes that preserve its status row's
  line counts. Refresh keeps the previous diff visible until replacement, but
  switching between staged and unstaged clears that side's old content even
  while the entry is hidden or collapsed.
- A refresh that reads back the patch already shown leaves the viewer alone:
  the entry keeps its diff object (`keepSameDiff`), and hunk positions keep
  coming from the last patch read for the same file and side while the new
  read is in flight. Hunk actions still wait for the patch of the current
  revision. A pathless refresh hint gives every file a new revision, so without
  this every edit an agent made anywhere rebuilt every open diff.
- Comparisons and Last turn hold the same promise. A comparison entry whose
  re-read brings equal content keeps its object (`COMPARISON_ENTRY_RULES` in
  `useRangeKeyedCache`), and an unchanged turn entry keeps its parsed diff
  (`keepSameTurnDiffs`). A pull request re-read keeps its entries too, so Find
  reads a pull request's patch from the snapshot and not from the shown entry.
- A background read that fails keeps the shown list and diffs and runs again
  (`lib/keepShown`); the error replaces them only after the last attempt. One
  failed read used to unmount the open diff together with an unfinished comment.
  With nothing on screen, or after the reader pressed Refresh, the error shows
  at once.
- A file with an unfinished comment stays listed with its last diff after a
  commit, revert or stage takes it out of its list (`keptDiffs.ts`), so an
  agent's commit cannot take away the text being typed. `keptDiff` on the entry
  marks it: it is not a change, so `stillChanged` leaves it out of counts, bulk
  actions and reviewed marks, and it has no actions of its own. The record
  belongs to one runtime, repository, branch and session, and goes with the
  comment. An open edit of an attached comment keeps the file only in the
  session it was opened in (`editing.sessionId`). A new comment's field shows in
  every session, so each session and branch that showed it keeps a record of its
  own. The text is keyed without branch and session, so it is still there
  on a file that is listed again. Turn files never leave their list and are
  not kept.
- While a comment is open an empty patch does not replace the shown diff: the
  file's content is read before the status that drops it from the list. A patch
  without the commented line is not shown either. The entry reads the whole
  file instead, and the viewer unfolds that line.
- A conflicted file (status `U`, `AA` or `DD`) shows its working copy, conflict
  markers included, against `HEAD` on both its staged and working rows; the
  server owns that read (`packages/web/server/lib/git`, `getDiff`). It offers no
  hunk actions, since that patch is not relative to the index.
- In a stacked list the first file the reader sees keeps its distance from the
  top while files above it change height or move (`hooks/useReadingAnchor`).
  A list at its very top stays at the top, as the browser's anchoring does, so
  a file that sorts in first shows up. A scroll someone else made since the
  anchor was taken (Find, navigation, a clamp) wins over the anchor. The windowed
  list keeps the browser's own anchoring instead. A diff that re-renders pulls
  the list back to its own position only while it is in view.
- Tree mode expands its selected file for fetching as well as rendering.
  Otherwise its default first file can wait forever for an unrequested patch.
- A navigation scroll owns the position until the reader moves it. Entries above
  the target still hold placeholders and grow as their diffs arrive, and the
  refresh and scroll-preserving paths move the shared scroller afterwards, so the
  hold re-aligns on content resizes and on scroll changes it did not make, except
  a find reveal, which cancels the pending alignment before it scrolls. Reader
  wheel, touch, pointer, focus or scroll-key input, a newer navigation request,
  another scope or directory, and the settle window end it; hiding the surface
  only pauses it, and showing it again resumes the hold. Choosing another commit,
  pull request or branch base ends it; a refresh of the same one, a selection
  that resolves for the first time and an automatic base that moves keep it, since
  that list is still the one the reader navigated in. A target that has not
  rendered yet retries per frame until the settle window ends, however slow the
  list, and the hold listens to the scroller found by that retry: the one present
  at the request may be missing behind a loading placeholder. `heldScroller` owns
  what counts as reader input and movement for this hold and the Git accordion's.
- Find uses the viewer's exact index-to-working or HEAD-to-index side. The
  combined HEAD-to-working fallback cache cannot supply those search results,
  and renames read their source separately from destination-only batch reads.
- Find source identity stays stable across unrelated scope data and file
  selection changes. Layout rematches existing content; side, whitespace,
  context and data revisions invalidate only the reads they affect.
- A patch that starts past line 1 can begin inside a docstring or a comment, so
  its colors are wrong until the lines above are known (`useWholeFileColors`).
  The entry shows the patch, then reads the whole file in idle time, one file at
  a time, and gives only the viewer the result: comments, Find and hunk actions
  keep reading the patch. The two reads must name the same blobs. A read is kept
  by those blobs, so reopening the panel or scrolling back does not repeat it.
  Neither the read nor its result runs while a panel moves.
  Files over 5,000 lines or 500,000 characters, plain text and pull requests,
  whose files come from the provider's API, keep the patch.
- File-action widths come from ResizeObserver's completed layout. Synchronous
  width reads during entry mounting would force one layout per file.
- File wrappers use `overflow: clip` so they do not create a scroll box that
  captures the sticky horizontal scrollbar. Action masks clear the measured
  control area without reserving width; touch actions stay in normal flow.
  A file header's review check is its last control before the stage button, in
  every scope and layout, and always at the same place. A reviewed file, or any
  file on a touch-only device, keeps a slot for the check at rest; an
  unreviewed file reserves nothing and shows the check at the end of the hover
  actions, where that slot would be.
- Only a header shown alone (`singleFile`, the wide layout) has a per-file
  layout toggle. A stacked list takes the layout from the toolbar's setting,
  which also clears per-file choices, so no row keeps a layout the list cannot
  change.
- Stacked expansion limits bound simultaneous Pierre instances and their DOM.
  At 40 files and above, `StackedDiffWindow` keeps a light row per file and
  a full entry only for rows near the viewport, focused, pinned by navigation
  or Find, or holding an open editor, an unsaved comment, a pending context
  expansion or a hunk action. An applied context expansion does not hold the
  row. A
  comparison reads patches only for expanded rows holding a full entry
  (`useStackedLiveRows`). A row remains addressable even when its full entry is
  outside the viewport. `DiffView` and the narrow Git panel list
  (`git/UnifiedReviewScopeView.tsx`) share this window; the panel also leaves
  far collapsed rows out (`WindowedRows`, see `git/DOCUMENTATION.md`).
- A comparison patch read with default context and over the large-diff limit
  (500 changed lines, or `LARGE_PATCH_CHARS` for very long lines) stays
  unparsed until Render anyway. Branch rows carry no line counts, so the entry
  cannot decide before the patch arrives. Render anyway, and a Find reveal,
  apply to the patch they were given for; a replacement patch is guarded again.
- View hooks run in the order shown by `DiffView`. Their effects retain the
  original ordering, including expansion initialization before pending navigation.
- Reviewed files (`useReviewedFilesStore`) share canonical scope keys with
  Walkthrough, start collapsed when a scope initializes, collapse when marked
  reviewed, and auto-unreview and expand when status/revision/patch metadata or
  targeted working-tree git refresh hints indicate the file changed.
- The tree file list's row toggle runs the same reviewed action as the file
  header and never selects the file or a folder. It shows at rest on a
  reviewed row (it is the row's only check), on hover, on its own keyboard
  focus and always on a coarse pointer. A row mark has no loaded patch, so it
  records the file list's fingerprint: an edit that keeps the status and line
  counts unmarks it only through a targeted git refresh hint, where a header
  mark also compares the patch.
- State and refs belong to the retained view instance. Passing them between
  hooks preserves their identities, cache scope and hidden-view lifecycle.
- An entry keeps its own loading, context expansion and hunk-mutation state.
  A nested repository reads its own status and exposes read-only file diffs.
- The toolbar adds no DOM wrappers. The shared scroll root,
  sticky headers, header-slot placement and review provider keep their hierarchy.

## Decisions

### Why the row toggle is a sibling lane over a reserved slot

A button cannot hold another button, so the toggle sits after the row button,
as the Git panel's stage and revert lane does, over an empty slot the row
button reserves at its end. The slot keeps the status letter in place and
carries the row button's hidden "Reviewed" text; the toggle draws the check, so
a reviewed row never shows two. Its tooltip goes through the list's
`DelegatedTooltip`, since the tree keeps every row mounted.

### Why stacked lists anchor by whole files and not by the browser

`overflow-anchor` is off in the stacked diff scrollers because the browser's
anchor jumped while Pierre highlighted and virtualized lines asynchronously.
Anchoring the first visible file's top instead ignores changes inside the files
the reader is past and below, and still holds the reader's place when a file
above grows or shrinks. A finer anchor would need lines inside Pierre's shadow
DOM, which re-render on every highlight pass.

### Why content and file rendering stay in the view

The content states and file list use the view's closure as inline render calls.
Splitting them into components added fibers and a render prop whose only purpose
was to pass the closure through dozens of props. The stacked list owns row
mounting and keeps row identity when the file count crosses its threshold.

### Why the stacked window keeps a row for each file

An offscreen row still supplies a scroll target for navigation, refresh and
Find. The full entry supplies the sticky header and diff when that row nears
the viewport. An entry in use stays mounted when its row scrolls away, so
scrolling does not close an editor or discard comment text. Having been viewed
once does not keep an entry: after Expand All, a scroll through a large list
would otherwise mount every entry again, the cost the window exists to avoid.

### Why the toolbar accepts action children

Repository, comparison and review actions are composed where their state lives.
The toolbar owns its row, fit measurement and options menu. Its props describe
those controls directly, so it has no type dependency on the view hooks.

### Why hook inputs use domain contracts

The hooks accept the values and actions they use. Deriving their inputs from
another view hook's entire return type tied unrelated responsibilities together
and made the setup hook a second copy of the component's prologue.

### Why stable setters and refs stay out of dependency lists

State setters, store actions and the refs passed by the retained view keep their
identities for its lifetime. The lists retain the original reactive dependencies;
including stable inputs would suggest changes that never occur.
## Reviewing files

The review action and its shortcut use the same file order as file stepping.
Marking moves forward to the next unreviewed file in that order and stops at
the end. Unmarking stays on the current file. The shortcut uses the focused
file when one holds focus, then advances the panel's navigation cursor.

### Why the review filter takes a separate file list

Review reconciliation always sees the full scope inventory. Rendering,
stepping and Find see the filtered list, because giving that list to
reconciliation would remove the marks that hid the files.
