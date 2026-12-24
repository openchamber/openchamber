# Files view composition

## Ownership

`FilesView.tsx` composes the file surface from this folder. Runtime adapters,
the tab store, shared editor helpers and artifact implementations remain owned
by their existing modules.

Each operation owns its state. Directory listing owns its request coordinator
and snapshots; file operations own create, rename and delete dialogs and
mutations; comments own selection and comment UI; tabs own selection and their
overflow observer. Saving, canvases, preview modes, editor configuration and
navigation each declare their state in their owning module. The loaded
document model holds the read baseline shared by opening, saving and freshness.

`FilesView` passes named domain dependencies explicitly. A consumer takes only
the part of each domain it uses, with no combined surface-state object.
File-kind derivation performs no reads, navigation or editor-panel effects.
Image-folder navigation owns its own listing, and pending navigation owns its
editor mask. Mobile keyboard clearance and editor shortcuts are independent
of pending line navigation.

The toolbar composes mode actions, source tools, clipboard feedback, speech,
open-in-app items and save status. The viewer composes rendered slots;
Markdown, HTML, source editing and the discard dialog have their own render
functions.

## Invariants

- A buffered media preview over the size limit still renders `MediaArtifact`
  in the error slot. Download uses the selected file's read options. Other
  read failures keep the retry action.
- Position memory retains coordinates only, without editor instances or file
  contents. Editor positions are read before DOM teardown collapses offsets;
  preview cleanup keeps the last scroll event's coordinates.
- Local open-in-app actions exist only for paths on this machine. Remote hosts,
  including WSL, cannot hand their paths to this machine's default application.
- The unavailable-HTML action changes only the current file's mode. It cannot
  persist a code-first preference that follows the user to a direct connection.
- Markdown preview containers accept programmatic focus without entering the
  tab order, so their scoped find shortcut works after opening or clicking them.
  The find controls mount with the row even when their trigger moves into More.
- The active file's find shortcut is claimed while focus is in its visible
  context panel, including the tab and header, as well as in the editor or
  preview. Editable panel controls and hidden file panels leave it unclaimed,
  and source search opens only while the source editor is mounted. Pressing it
  again from the header returns focus to the search field that is already open.
- Mobile line comments collapse native text selection while the comment bar is
  open because the system copy/paste toolbar would cover it. The line-range
  decoration preserves the selected range; desktop keeps native selection.
- Unfinished comments of every kind belong to the file, not to `FilesView`:
  `useFileComments` reads them from `lib/unfinishedComments` by runtime and
  path, so they survive a file switch, a closed tab and an unmounted view, and
  follow a rename. Changing the workspace root does not touch them.
- Git gutters accept an empty baseline only for a status-listed new file.
  Ignored and untracked-by-HEAD files can also return an empty original and must
  not appear wholly added. Refetch keys include the file's own status and branch,
  so unrelated status refreshes do not reload the baseline.
- Line blame (Settings → Git, off by default) runs only on computers: phones,
  tablets and VS Code get neither the note nor the setting. The server returns
  the exact text Git blamed, and the note shows only when that text equals the
  saved text the editor holds (byte order mark and line endings aside). Any other answer
  names nobody, because a file rewritten on disk with the same line count would
  put an author on someone else's line. Text reloaded from disk drops the blame
  at once; the user's own edits and saves keep it, mapped through the edits,
  until the new one arrives, so the note does not blink on autosave.
- Line blame is read only while the loaded file's source editor is on screen.
  It is read again when the saved text, HEAD commit, branch, ahead/behind or
  the file's status entry changes, and when an agent command finishes in the
  repository. A commit made in an outside terminal shows after the next Git
  status read.
- Shiki token colors replace Lezer colors when enabled, while Lezer's language
  remains for indentation and folding. Competing highlighters cannot both color
  the same source.
- Phone search clears match options unavailable in its compact find bar, so a
  desktop option cannot silently narrow results without a way to change it.
- A file's freshness baseline advances only after an observed read. Unsaved
  text or draw.io edits and failed reads leave it pending. Text that becomes
  binary takes the full reload path so binary guards run before rendering.
- New text from disk goes into the open editor in place, for every text file
  up to `MAX_OPEN_FILE_BYTES` and SVG source, so the cursor, selection, scroll
  and focus stay on the same text and keys pressed meanwhile land there. Undo
  afterwards takes back only the user's own edits, so autosave never writes
  the text from before the disk change back. A full reload
  remounts the editor and loses all of them; it remains for binaries, files
  over the limit, a file found again after it was missing, and a replaced
  file (`notifyFileContentInvalidated`). Every observed read records the
  encoding it was read in, also when the text is unchanged, so saving after a
  re-encode on disk sends the new encoding.
- Known binaries never load as UTF-8 because a later autosave could corrupt
  them. A text file the server reads in `unknown` encoding (`X-File-Encoding`)
  opens read-only with a notice, in the source editor and in a guest file
  editor alike, for the same reason: its unreadable characters would be saved
  as replacement characters. Every save sends the encoding the file was read
  in, so the server refuses one that no longer matches the disk. Enterprise mode shows
  draw.io XML because its external frame would
  receive document contents.
- Virtualized code-preview keys include worker readiness and row height. The
  worker becoming ready or metrics changing must remount the file because Pierre
  reads those inputs at mount; pending highlights cannot stay on the main thread.
- Unsaved text belongs to its file, not to the editor. Every change that makes
  the editor's text differ from the loaded content goes through `editDraft`,
  which mirrors it into `lib/fileDrafts`; a successful save removes it, and a
  load restores it over the content it read. Showing another file, from the
  tree, a tab, or a line jump, never asks and never drops text. The file's
  context-panel tab shows a dot while text waits.
- A rename or move carries the text to the new path (`lib/fileDrafts` follows
  `filePathMoves`), and deleting a file or folder drops the text inside it.
- A delete, from the open file's menu or the sidebar tree, goes through
  `closeDeletedPath`: it drops the unsaved text first, so nothing asks and
  Auto-save cannot write the file back, then closes every file tab at or below
  the path and selects the file the active tab names.
- Only a closed tab drops its text, so every user close path goes through
  `closeFilesKeepingDrafts`: the tab strip's close button, its Close others /
  left / right / all menu, the close shortcut and the editor's own close. A
  programmatic close (`closeContextPanelTabs`) discards the text with the tab,
  unless another project's panel still has that file open. A preview tab
  holding text is pinned instead of being replaced.
- With Auto-save on, loading another file first writes the text waiting in the
  others, each draft tried once, and a close writes the text and closes
  without asking through the saver the editor registers
  (`useFileDraftAutoSaver`). The prompt appears only when that write fails.
- Writes to one file run one after another through `queueFileWrite`, the
  editor's own save included, and a queued draft write reads the newest text
  when its turn comes, so an older write never lands after a newer one. A
  close closes only when none of its files still holds text after its writes;
  text typed during the write keeps the tab and asks.
- The unsaved-change prompt stays modal without a separate Cancel action.
  For a close it names the files whose text would be lost. Canvas edits live in
  the canvas frame and cannot wait in a store, so a switch away from an edited
  canvas still asks first; guarded save or discard permits one navigation
  without reopening the prompt.
- Hooks run unconditionally in the order shown in `FilesView`, including mode
  defaults before pending navigation.
- State, refs, effect dependencies, editor keys and lazy preview lifetimes
  survive the split unchanged.
- The content area shows only the loaded file. A tab switch or close selects
  the next file one render before its load starts, so until the loaded path
  matches the selection the viewer shows the loading state; rendering the
  previous file's text as the new file's kind parsed a 2 MB one-line JSON as
  Markdown for minutes. A rename keeps the loaded document on screen.
- The viewer's render functions return the existing element trees. Exactly one
  guest canvas mounts, with its existing remount key.
- The file position cache remains module-scoped and bounded to 100 entries.
- Runtime and directory guards still belong to the operation performing the
  read or write. Moving an operation does not change its authority.

## Decisions

### Why blame has its own route client and not a `GitAPI` method

Only the source editor on web and desktop reads blame, and both reach the same
OpenChamber route. A `GitAPI` method would ask VS Code for an implementation
that no view there calls.

### Why unsaved text waits per file and does not prompt on a switch

The tree, the tab strip and line jumps change the shown file through the tab
stores, without asking the editor, so a prompt in the editor's own select
handler never ran for them and their switch silently replaced the text. Keeping
the text per file in a store makes every switch safe without routing each
entry point through the editor. A close still asks, because there the text
would have no tab left to come back to.

### Why waiting text wins over a file changed on disk

When a file changes on disk while its text waits, coming back shows the waiting
text over the new content, and saving writes it over that change. This matches
an open file with unsaved text, where the freshness poll also leaves the text
alone. With Auto-save on the window is short, because leaving the file writes
the text at once.

### Why waiting text lives in memory only

`lib/fileDrafts` is not persisted: a page reload or app restart drops text that
was never saved, as it always did for the open file. Persisting file contents
to local storage would keep source text in the browser profile and needs its
own decision.

### Why the viewer waits for the loaded path and not every select handler

The tree, the tab strip, a close and a restore change the selection through the
tab store, and only the tree's handler clears the old content. Checking the
loaded path where the viewer picks what to show covers every entry point at
once; clearing the content in each handler would miss the next one added.

### Why render functions preserve the element tree

The viewer and the phone's tree panel are render functions.
Adding component boundaries would change the editor's position in React's
tree and could remount it during a file or mode switch.

### Why state declarations precede the operations that use them

Opening, saving and freshness share the loaded document and draft. Their state
declarations run before those operations, in the module that owns each state,
so the split keeps that lifecycle without introducing a surface-wide state
container.

### Why the keybind reads Markdown mode through a callback

The keybind registration precedes file-kind and preview-mode derivation.
Its callback reads those values only when a key is pressed, preserving the
original closure's evaluation time without moving the registration.

### Why lazy artifacts have a separate module

Lazy component identities are created once per module load. Keeping them out
of the preview hook preserves their lifetime and React Fast Refresh's
component-only module boundary.
