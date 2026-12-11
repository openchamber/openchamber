# Linux: Draw an input's decorations

Follows `0005-input-decorations-core.md`. Not upstream yet.

On Linux a multiline input got its decorations and drew the text without them. This draws them: styles as text tags on the input's buffer, fills, icons and labels in the text view's `snapshot_layer` under the text. The value, the undo history, the input method and what assistive technologies read stay GTK's.

Four places where GTK does not do what one would expect:

- **Room for a label.** GTK cannot replace a range's glyphs without changing the text. A chip's text is made a tenth of a point tall, but for its second character, whose letter spacing makes the room. It keeps the font's size, so a line of only a chip stays as tall. It is not the first character, because Pango takes the letter spacing off both ends of a line.
- **Deletions.** An edit that cuts a chip deletes all of it. A `delete-range` handler moves the signal's own iterators, so GTK deletes and records one edit; not while it undoes, which deletes exactly what it recorded. gtk4-rs hands that signal's iterators over read-only, hence the one `unsafe` block.
- **Typed text.** Text inserted inside a tagged range takes its tags. They are taken off it again.
- **Input methods.** GTK gives the preedit text the tags at the caret. Beside a chip those draw nothing, so what is composed would not show; the chip there shows its own text until the composition ends. A list that comes during a composition waits for its end.

## Tests

`text_decorations::tests`, in the crate. They need a display (without one they return early and pass, so such a pass does not count):

`GDK_BACKEND=x11 xvfb-run -a dbus-run-session -- cargo test --lib text_decorations::`

The input method tests compose through GTK's own plumbing: `TestIm`, a `GtkIMContext` registered on the `gtk-im-module` extension point, sends the text view pinyin and kana compositions step by step.

## What to verify

- The tests above.
- With a real input method (ibus and libpinyin, once): composing right before and right after a chip shows the text composed and leaves the chip in place.
- By eye: a selection over a chip. GTK draws selected text in the selection's color, so the one character that keeps the chip's room may show through behind its label.
- Nothing calls the press and hover handlers from a real pointer in the tests; they test what is under a point and what a press there is. Click and hover a chip.
