# Keys an app takes before the Editor does

The Files editor's Vim mode runs React's own Vim engine over a document of its own, so the native `Editor` has to give it the keys. Off until `captureKeys` is set.

- `captureKeys` names the keystrokes the app gets. Typed and pasted text comes too, while the last answer asks for it (`text`).
- `onKeyCapture` hands one key over. The next waits in the editor until `answerKey` answers it, so fast typing meets the text and the mode the keys before it left. The event has the rows around the view, for motions by rows and pages.
- The answer carries the edits, the selections, the block carets and the scroll. `handled: false` lets the editor do what the key does by default, after those edits.
- A change the app did not make (a press, an undo from a menu, a new `value`) comes as an event without a `key`. What is typed natively in insert mode is told with the next key, not on each letter.
- An answer to an older event only releases its key: the text or the selections changed since.
- The first event has the undo history, and `setHistory` gives it back, so turning the mode on and off loses no undo step.
- The `blockCaret` part draws behind the characters, and as an outline without the focus. `blockCaretHeight` is the height of a whole one, in the middle of its row.

The history's round trip is tested in `buffer.rs`.
