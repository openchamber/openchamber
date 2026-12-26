# web-modal-keeps-its-tap

A tap that closes a modal no longer clicks what the modal covered.

A press ends at `pointerup`. The app closes its sheet there, the leaving sheet lets pointers through, and the browser then makes `mousedown` and `click` of the same tap for whatever is under the finger. In OpenChamber on a phone, Take photo in the composer's attachment sheet moved the caret of the text field below it, so the photo landed inside a word.

The engine now cancels the default action of that `touchend` when the modal the touch began in is leaving or gone.

What stays:

- A tap in a modal that stays open: its fields take the focus as before.
- A tap that swaps a view for a field in place, as the phone's closed composer does. The browser's mouse events give that field the focus and bring up the keyboard.
- Mouse and pen.

Run `node --test crates/nsh-platform-web/web/nsh.test.mjs` on the materialized engine ("a tap that closes its modal keeps the browser from clicking what was under it").
