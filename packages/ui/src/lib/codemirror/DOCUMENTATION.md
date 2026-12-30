# CodeMirror editor extensions

## Ownership

This module owns file-editor extensions, language selection, syntax colors and editor-local navigation. Editor callers own file access, persistence and runtime-specific extension selection. The shared Highlights engine owns lexer loading and language fallback.

## Invariants

- Caret blinking keeps the 1.2 second cycle and restarts visible after edits or selection changes. Both editor and document focus are required for its timer, because editor focus alone survives window deactivation.
- Recreate the highlight extension when its language or theme changes. Tokenizer edits use pre-edit document coordinates; a line-count mismatch resets from the editor document to avoid coloring unrelated text.
- Lines of `MAX_HIGHLIGHTED_LINE_LENGTH` characters or more keep their text without syntax colors, the same limit the diff view uses. One mark per token on a 2 MB line rebuilt hundreds of thousands of decorations on every scroll step.
- Visible syntax lines finish tokenization before paint, because background batches otherwise leave stale colors on screen. Highlights compiles WebAssembly during import, so the editor stays plain text until loading completes.
- Multiple-cursor selection drawing is desktop-only because it replaces native selection and its touch handles. Vim retains Ctrl+D for half-page scrolling; modifier-click on a relative import takes precedence over adding a cursor.
- Undo and Redo keys stop at the code editor, also with nothing to undo or redo. VS Code turns such a key that leaves its webview into an Undo or Redo of the whole page. Undo then took back typing in another field, such as a skill's description. On Windows, VS Code also catches Ctrl+Shift+Z, which CodeMirror leaves unbound there, so the editor stops that key without giving it a command.
- Text that arrives from outside the editor is applied as line changes (`replaceText.ts`), never as a whole-document replacement, which dropped an open comment and moved the scroll. Lines that occur once in both texts pair up and the equal lines beside them follow, which stays fast when a whole large file is rewritten (`changedLines.ts`). Both texts are compared with one more line break at the end, so text added below the last line does not count as a change of that line. The same transaction carries a scroll snapshot, because parsing right after it updates the view again before CodeMirror corrects its scroll. Block widgets follow the end of their line and survive a rewrite of that line. A caret at the start of a line stays on that line when lines are inserted above it, where CodeMirror kept it before the insertion and the next key went into the new text. A selection inside rewritten text shrinks to a caret, where CodeMirror turned it inside out and editing commands rejected it. Only then does the transaction set a selection, because a set selection ends an IME composition and resets Vim's repeat of the current insert. Windows line breaks in the new text count as plain ones, as the document stores them, because a change that split a `\r\n` pair added an empty line. The change stays out of the undo history, so Undo and Redo take back and bring back only the user's own edits and never restore text from outside, which autosave then wrote to disk. When the outside text touches the range from the first to the last of the user's own edits since the history began, Undo and Redo included, the history starts over instead (`undoHistory`): CodeMirror maps each step through the outside change, and a step whose text the outside change rewrote then mixed both texts. A change between two of the user's edits also clears the history, which loses undo steps but never mixes text. One range keeps the check cheap after a Replace All, where a list of edits froze the editor for seconds. Any change kept out of the history counts as outside text. The reset and the change go in one update, because on iOS a key CodeMirror holds for the next frame otherwise landed at positions of the old text.
- Symbol outlines and sticky scopes share the editor's syntax tree. They cover declarations available from parsing; cross-file definitions and references require type information outside this module. Symbol lines are 1-based, navigation offsets point at names, and heading depth is its level minus 1.
- Git hunk offsets and baseline replacement text include line breaks so reverting restores the exact baseline. Markers map through edits until the delayed diff completes; an overlapping refreshed hunk keeps its preview open.
- Git preview actions preserve editor selection and focus. Deletion markers straddle the removed-line boundary, including removals above line 1.
- Line blame keeps the text blame was read with and maps each editor line to a line of it. A line without a match is uncommitted, and one that returns to its original text between matched neighbors gets its commit back, so undo needs no new read.
- A blame card, open or still loading, belongs to one commit on one line. New blame that gives the line another commit closes it, so a message never shows under another SHA. Hovering opens it for as long as the pointer stays; a click, a tap, or Enter on the focused note (Escape, then Tab from the text) keeps it open until Escape, a press elsewhere or an edit.
- Import links accept relative specifiers only, because package and alias resolution needs project resolver settings. An unreadable directory leaves resolution failed unless another candidate exists; it cannot establish that a file is missing.
- Indent guides stay inside leading whitespace and use character-width units for font alignment. Blank lines use the deeper neighboring indentation so guides continue through gaps; their tone derives from editor text because the page border tone barely shows on the code background.
- Search-panel space scrolls with the content so line 1 remains accessible while the panel floats over later text. Scroll compensation compares actual applied padding, preserves visible text farther down and returns to the file top when added space would still cover line 1. Panel lookup waits for DOM mounting; its gap matches the default content padding.
- Sticky scopes measure the first visible line again below their own overlay, because pinned rows cover the initial measurement. The overlay covers the gutter and shows each pinned line's own number aligned with the line-number column.
- Vim mappings are page-global. Replacing a mapping set removes the previous set first, including when multiple editors share the page. Only key-to-key map lines are supported; unsupported lines receive 1-based error positions instead of partial interpretation. The accepted silent, nowait, buffer and unique modifiers have no effect in this editor.

## Decisions

### Why a timer caret and not the CSS blink

CodeMirror's stepped CSS animation keeps the compositor ticking every frame despite changing visibility only twice a second. A timer avoids that continuous work and leaves a steady caret with no timer in an inactive window.

### Why Highlights colors and not a second syntax color source

Inline Highlights marks match file-view colors while the Lezer language extension remains available for indentation, folding and brackets. Disable theme syntax colors when Highlights supplies them to avoid competing token colors.

### Why fallback happens inside the language parser

CodeMirror can parse while creating state or applying a transaction, before a caller can force a parse. The editor keeps the original language data and support extensions but gives a failed parse a plain-text tree. The original parser does not reuse that tree. The current transaction, file contents and draft survive, and a later parse can try the original language again.

### Why configurable find and not the default Mod-f binding

Find reads the Settings override on every key press and runs ahead of editing commands, because users can rebind it onto an editing key. Fold-all shortcuts remain absent because their Ctrl+Alt bracket chords cycle favorite models.

### Why bounded git diffs and not markers for every file

The marks and line blame come from an exact line diff while a file has up to 1,000 removed and added lines. The time that diff takes grows with the square of that number, and a rewritten file of 1 MB held the window for minutes, so past it the lines both versions share are matched as for outside text and only short blocks get the exact diff. A rewrite then shows fewer, larger hunks, and reverting them all still gives back the committed text. `maxEditLength` reaches the diff library through the options `parseDiffFromFile` passes on, and a diff that exceeds it throws there.

The gutter skips files beyond its size limit because repeated line diffs cost more than the markers are worth. Preview actions stay at the start of the line because an unwrapped widget can extend beyond the viewport; Close uses a word because a bare cross beside Revert suggests discarding the change.

### Why the blame card waits for the commit message and not opens at once

The message sits above the card's buttons, so adding it to an open card would move them under the pointer. A failed read opens the card with a line saying so, because a missing message would look like a commit without one.

### Why permissive JSON checks and not strict JSON parsing

Configuration files commonly allow comments and trailing commas under a `.json` name. Replacing those spans with spaces preserves diagnostic offsets, and reporting only the first parse error avoids recovery noise.

### Why selective language imports and not loading every parser up front

Common languages load statically and less common languages load on demand to limit the initial bundle. Language lookup also uses the chat and diff highlighter's extension names to cover files beyond CodeMirror's filename table; Make-like files use shell syntax when a dedicated mode is unavailable.

### Why neutral occurrence fills and not the selection tint

A warm selection tint beneath red keywords resembles an error box, so other occurrences use a neutral text-color fill and the primary occurrence uses an outline. Translucent Markdown code backgrounds keep selection and match highlights visible.

### Why scalable search controls and not fixed input heights

Search input height follows interface text size so fields grow with their neighboring controls. Toggle icons use absolute positioning so collapsing the original label text does not shift the icon; matching input widths reserve space for the action buttons.

### Why constant editor themes live at module level

CodeMirror keeps every editor's styles in one style element and rewrites all of
it when an editor brings a theme object it has not seen. A theme built inside an
extension function is new for each editor, so opening the side chat's composer
rewrote every editor rule on the page and left one more copy behind.
