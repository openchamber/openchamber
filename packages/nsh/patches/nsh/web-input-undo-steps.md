# Web: Undo and Redo walk the user's steps

Follows `web-input-decorations.md`. It changes only the inline editor, the field of an input with `decorations`. A plain
`<input>` or `<textarea>` keeps the browser's history untouched.

The inline editor draws its chips and styles with an editing command of its own, so that the browser's Undo can still
find the nodes. That drawing is a step of the browser's history:

- Undo had steps that changed nothing, and Redo replayed a drawing over text that had already come back. The text then
  stood there twice. This happened because the app answers a change at once, from inside the browser's Redo, and an edit
  made there does not end the redo.
- Now the editor reads a user's Undo or Redo in the next task, after the browser has left its command. It passes the
  steps that only draw, and it does not draw with a command while something can still be redone. If the ranges changed
  meanwhile, they show as highlights until the next edit.

One Undo takes back what CodeMirror takes back in the same place: typing and deleting that touch and follow within half
a second. A line break, a paste, a pause or a caret move by key or pointer starts a new step. `Player.historyPause` is
that time in milliseconds. The browser tests set it to 0 to compare the browser's own steps with a plain textarea's.

Undo gives back the selection the user had. When the app selected a word to replace it, that is the caret before, so the
next letter does not overwrite the word. Redo leaves selected what took the place of a selection, as CodeMirror does.

The editor keeps 500 states. Past that it drops states from inside a step first, so a long burst keeps the text it started
from and one Undo stops there. An Undo or Redo that finds no recorded text goes back to the last one it did find.

`document.execCommand("undo")` from a script still moves by one step of the browser.

Run `node --test crates/nsh-platform-web/web/inline-input-browser.test.mjs` on the materialized engine.
