# One undo takes back a burst of typing

`Editor` started a new undo step at every word, so one Undo took back only the last word. It now groups edits as CodeMirror's history does:

- Typing and deleting go on with the last step when they come less than 500 ms after the last edit, the caret has not moved in between and they touch what the step changed. With several carets one of them is enough. A burst may last longer than that as a whole.
- A line break, a paste or a command starts a step, and what is typed at its place right after it belongs to that step. Typing elsewhere does not: after the file is loaded again from disk, one Undo takes back only what was typed.
- Undo, Redo and a moved caret end the step.

Every editor gets this. The app's two, the Files editor and the note editor, are both CodeMirror with its default history in React.

Unit tests are in `buffer.rs`.
