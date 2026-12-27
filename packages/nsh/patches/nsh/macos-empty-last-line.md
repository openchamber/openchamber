# macOS: The caret on an empty last line stands where its text will

A multiline input's lines are apart by the paragraph style's line spacing. After some edits TextKit 2 leaves that spacing out above an empty last line, so the caret stood 5 pt too high (22 pt lines of 14 pt text) until a letter was typed.

Measured with a small AppKit program on macOS 27.2.1, with the input's text view set up as here: it happens in plain AppKit after typing a letter on the last line and deleting it, whether or not the app sets the typing style. New paragraph attributes on the text do it too, so since `macos-input-line-direction` an Arabic line followed by a line break showed it at once. Two remedies kept the caret right at every step: laying the whole text out again, and giving the last line break its own paragraph style again. The patch does the second (`space_last_line`), which lays out the last paragraph alone.

It runs after everything here that edits the text or its attributes: an edit, a value or style from JS, decorations, the focus and an animated color. It leaves marked text alone; the end of a composition comes there too.

There is no automated test: only a Mac shows it. Checked there in a package by clicks, typing and Backspace, in English and Arabic. Type a line, a line break, a letter, and delete the letter; then the same under an Arabic line. The caret must not move up.
