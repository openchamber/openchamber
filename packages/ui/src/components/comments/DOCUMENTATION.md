# Comments

## Ownership

This module owns comment fields, cards, selection placement, the controller
that connects file and diff comments to composer drafts, and reopening what a
comment was written on (`useOpenCommentSource`). Draft persistence
belongs to the stores; prompt editing and submission belong to the
[composer](../chat/composer/DOCUMENTATION.md). Review state and submission belong
to [review](../review/DOCUMENTATION.md).

## Invariants

- Attaching a comment creates composer context without sending a message.
  Review actions are available only where the host accepts that comment kind.
- A refused save keeps the field and its text because the comment has no other
  saved copy. A review field closes only after its host accepts the comment.
- Saving retains a snapshot of the selected range and stops event propagation
  so parent selection clearing cannot change the comment's destination.
- Drafts match their diff origin as well as their path. A pull request's lines
  and the working file's lines can differ at the same path.
- A Walkthrough can update an old Git-escaped draft label only for an exact
  commit and a unique mapping in that diff, within the draft's worktree and
  session. An ambiguous label remains in the composer without a file link.
  Diff viewers match new drafts by file identity before reanchoring;
  an escaped legacy label alone cannot identify a literal pathname.
- A comparison comment reopens in its diff, never the file on disk:
  `useOpenCommentSource` hands commit, branch and change-request origins to the
  git tab (`openCommentLocation`) or the phone's Changes as one
  `CommentLocationRequest` (`lib/commentLocation.ts`). A working-tree comment
  opens the file; a turn comment opens its turn's diff. A runtime that cannot
  show the place offers no opener for it.
- `lineSource` returns the same object for unchanged content and null while
  lines are unavailable or a range has no single line source. `contentVersion`
  changes with that content. Effects read current host callbacks because hosts
  can supply fresh closures on every render.
- Reanchoring updates stored line numbers so cards, composer context and agent
  context agree. An open field retains the code anchor captured on selection
  through subsequent moves; a rewrite must not replace it with unrelated code.
  Saving an edit replaces old neighbouring context and clears its changed-code
  mark, including when replacement context is unavailable.
- Whole-file comments have start and end 0. A diff viewer closes its open
  whole-file editor when it shows another file; the files view and Changes keep
  one per file.
- Unfinished comments in the files view live in `lib/unfinishedComments.ts`,
  keyed by runtime, file path and field kind (line, whole file, selected code).
  An entry holds the text, the range, the code anchor and the pasted image
  files, and is written while the user types, so a file switch or an unmounted
  view loses nothing. It never enters the composer draft store before Attach.
  Attach, Cancel and Escape remove it. Leaving the file closes a new field
  with no text; an edit whose text was cleared is still an unsaved edit.
- Fields in Changes follow the same rules in a store of their own
  (`diffCommentStore` in `views/diffView/keptDiffs.ts`), keyed by scope as well,
  so a staged and an unstaged comment on one file stay apart.
- An edit belongs to the composer target it started in. It is hidden while
  another target is current or its file is not shown, and leaves that chat free
  for a new comment. It ends when its own target's drafts no longer contain the
  comment. A send or queue attempt takes the comment out before it is accepted;
  if the attempt fails and `restoreDrafts` returns the same draft object, the
  edit returns with it. The store holds such an edit weakly by that object, so
  an accepted send frees it without a signal. This holds for callers without `kept` too: their fields
  live in a store of their own and end with the view. `hasUnfinished` counts
  hidden edits, so a virtualized row that holds one stays mounted.
- Send and Queue first save the changed open edits of their own composer target
  (`saveCommentEditsForSend` in `openCommentEdits.ts`), so the message carries
  the text on screen. An edit still equal to the text it opened with
  (`savedText`) is skipped, because the comment may have changed elsewhere.
  An emptied edit, a full store or a pasted image that fails to attach holds
  the send with a toast. Only the text is saved; the code and range stay as
  they were. An editor that keeps its text in component state (a composer
  context row, the quote popover) takes part through `useCommentEditorSave`.
- That step can wait for images or for a detached panel window, while the user
  switches chats or keeps typing in the one shared composer. After a wait the
  send stops if another draft is shown, and otherwise starts again from the
  current render without asking the panel twice (`panelAsked`).
- An edit keeps its form and pasted images until every cited image is attached.
  Each file attaches once per draft, so a retry sends only the missing ones.
- A press outside closes an empty new field but never an emptied edit of a
  saved comment: desktop Send submits after that press has bubbled. A quote may
  be sent without a comment, so emptying one in its row or popover is a save;
  a code comment needs text and its row stays open.
- A move carries unfinished comments to the new path and relabels every saved line or selected-code comment under it, in each chat on that computer, whether or not it is being edited. Diff, plan, terminal and pull request comments keep their label: it names a diff, a saved plan or another place, which a rename in Files does not move. A comment made in the VS Code editor keeps its label too, because it names the file relative to the workspace and the move matches absolute paths only. `closeDeletedPath` drops everything under a deleted path. Both work with no files view mounted.
  A code selection field whose document changes updates only an entry that still
  exists, so a closing view cannot write a moved or deleted one back.
- Comment shortcuts wait for IME composition to finish because Enter and Escape
  also confirm or abandon candidates. Mobile submission follows the prompt's
  Return key setting; desktop keeps the field's Enter preference.
- Picker hosts report text and caret changes, mark pastes and caret moves as
  untyped, and give the picker first refusal on keydown. Replacement leaves the
  caret after inserted text, coordinates use the viewport, and the picker stays
  within the field wrapper's width. Snippet expansion happens on message send;
  agents, commands and file mentions do not resolve inside comment fields.
- Pasted images remain local until the comment attaches. Only images still
  cited in the saved text join composer attachments, so cancelling leaves no
  attachments behind. Clipboard file and file-item entries can describe the
  same image and require deduplication. A reopened field gets its images back,
  and a new image in a comment field, the composer or an annotated picture skips
  names held by unfinished comments (`heldCommentImageNames`).
- A gutter drag follows the pointer on the window so selection survives leaving
  the gutter or editor. Its config retains identity to avoid rebuilding the
  gutter. Edge scrolling inside the editor starts only after the range grows,
  so a wobble on the first or last visible line stays a click.
- The click dispatched in the mouseup task after a drag counts as its release,
  even over the code or outside the gutter. Hosts must not clear selection as
  though that click starts an unrelated outside interaction.
- A code editor's selection is offered for a comment only while it is one
  non-empty range in an editor the user works in; several ranges keep plain
  editing. The quote is the selected text of the editor's current document,
  unsaved edits and whitespace included, and a range that stops at the start
  of a line ends on the line before. The quote is captured when the field
  opens. A new file, a hidden view or a closed editor closes the menu; a field
  with text reopens with its quote at the copy nearest its old place, or at its
  old line once the quote is gone. While the field is
  open, edits to the document move only where the quote is drawn, and a
  refresh that replaces the whole document finds the quoted text again, the
  copy nearest its old place; once the quoted text is gone, the field keeps
  its last place and no highlight.
- Pressing the open field's suggestion list or its editor's scrollbar keeps the
  field open; any other press outside the field closes it only while the field
  is empty. Once the user has typed a comment, outside clicks leave the floating
  field open and a close button appears on the pill's top-start corner so
  explicit close and Escape discard it without shifting controls or narrowing
  the text area.
- A selection whose ends are both off screen still offers Comment, anchored
  at the top of the screen.
- A rendered-preview selection that starts in the preview and ends at its
  trailing boundary, as a triple click on the last paragraph does, still
  offers Comment: the range is clipped to the preview before it is measured
  or quoted. A selection that starts outside the preview, or takes text or
  media past it, offers none.
- `FloatingCommentPill` is the floating field's shell (glass pill, corner close,
  round submit button). The picture viewer types its labels in it too, so a
  change to its look shows in both. On touch its close button reaches outward, so
  a tap on the first letter places the caret and never cancels.
- The open comment field is placed by its own measured size inside the
  window, so an anchor near an edge keeps the textarea and Attach on screen.

## Decisions

### Why embedded fields use a textarea and not the composer editor

Diff annotation slots and file-editor block widgets nest the field inside
another editor's DOM, where CodeMirror caret ownership causes jumps to the
start of the line. A textarea keeps its own caret and selection; ordinary page
DOM uses the composer editor so comments render prompt syntax consistently.

### Why rendered previews use partial source anchors and not exact matching alone

Markdown markers interrupt rendered-text matches, so preview mapping tries
shorter anchors. A multiline fragment needs both ends located; a partial match
omits the range because a single-line range would misidentify the quoted code.

### Why code selections read the editor state and not the browser selection

The editor state holds exact positions, so a repeated fragment gets the lines
it was selected on, with no text matching. The browser selection misses lines
outside the rendered viewport and is empty where the editor draws its own
selection.

### Why the code selection menu reads a store and not the editor host's state

The editor reports every selection change, many per drag. Its extension writes
to a store that only the menu subscribes to, so a drag re-renders the menu
alone; state in the host would re-render the whole files view each time. The
menu is keyed by the host's scope, and its unsubscribe closes the menu, so a
hidden editor or an unmounted host leaves no menu or
document listener behind.

### Why only touch editors get a highlight overlay

The desktop editor draws its own selection and keeps it visible after focus
moves into the comment field. A touch editor uses the native selection, which
the field's focus clears, so the menu marks the quoted text itself.

### Why several selections get no Comment and not a joined quote

Joining ranges would quote the code between them or drop some of the selected
fragments, and the quote must be exactly what was selected.

### Why mobile highlights share the popup layer and not a body-level overlay

The mobile files panel is a z-50 overlay that covers a separate body-level
highlight. The highlight stays inside the popup layer while only the field
follows the keyboard, keeping the quoted selection visible and stationary.
Opening the field preserves the selected quote through the activating tap.

### Why comment bands use selected-row fill and not hover fill

Diff bands inherit the selected row's computed fill, including its addition
tint. The selected-line variable excludes the transient hover tint left by
clicking the plus button.

### Why mobile actions use words and not tooltip-only icons

Phones have no hover tooltips, so context sits above the field and actions use
labels. When suggestion, review and attach share a row, attach uses its
paperclip alone because 3 worded actions do not fit.

### Why the whole-file label stays fixed and not the path

The short whole-file label stays readable in narrow cards by allowing the
longer path to truncate.

### Why the whole-file editor lives in the sticky header and not at the file top

Opening the editor while scrolled down keeps it visible below the header.
Saved cards stay under that header so the file's diff does not move.

### Why unfinished file comments live outside the view

A phone's Back unmounts the files view, so hook state would lose the text there,
and a move or delete can happen while no view is mounted. The composer draft
store was rejected because everything in it is already attached to a message.
Like `lib/fileDrafts`, the store lasts until the page reloads.

### Why soft Send drops deferred Shift and not hardware Shift

iOS autocapitalization can report phantom Shift on the soft Send key. Deferred
Shift is ignored only for mobile Return-key sending without a hardware keyboard;
hardware and desktop input retain their modifier semantics.

### Why the open annotation comes last and not between saved annotations

Pierre keys annotations by index, so inserting a transient field in the middle
rebuilds every later annotation. The open field stays after saved annotations
to preserve their identity.

### Why a comparison comment reopens in its diff and not in the file

A comment on a commit, a branch comparison or a change request names lines of a
version that is published or historical, so the file on disk is a different
version and may not have those lines at all. `useOpenCommentSource` therefore
sends the three origins to the comparison's diff; only a comment on uncommitted
changes or a file quote opens a file. Always opening the file was rejected as
wrong rather than imprecise: it would show text the comment never quoted. A turn
comment goes through the turn's own diff, never a branch comparison, so it
cannot relabel "Last turn"; without a recorded turn it has no opener.

### Why the request carries the whole comparison

The request names the comparison itself (the change request and its revision,
the commit, or the branch and the base it was read against) instead of the
opener selecting it first. In Electron the git tab can live in a detached
panel window; `openCommentLocation` is a routed action, so the comparison and
the line reach that window together, and the surface that takes the request
opens the comparison there. A branch jump shows the recorded base only while
the person stays on it and never writes it as the branch's saved base.

### Why the surface decides whether the opener exists

`canOpen` asks about the pair (comment, current runtime), not the comment alone:
VS Code's editor shows files, so a comparison comment there would land on
another version; the branch scope compares the checkout, so a branch comment
needs that branch checked out; the mini chat has no viewer. The opener is only
offered where opening it cannot lie.
