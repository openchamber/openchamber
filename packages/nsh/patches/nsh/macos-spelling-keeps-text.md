# macOS: Spelling marks words and never rewrites them

Not upstream yet.

An `Input` has `autoCorrect` on by default, and with it AppKit corrected words as
they ended: `їжак` became `Їжак`. Quotes and dashes followed the user's settings
of Keyboard › Text Input, which are on in a new account, so typed code changed
too. A single-line input's editor took all of these from AppKit, also with
`autoCorrect={false}`. In a prompt or a note the text that was typed is the text
that must stay.

Neither the text area nor the single-line editor corrects words or substitutes
quotes and dashes now. With `autoCorrect` a text area still marks misspelled
words, and both still expand the text replacements the user made themselves, when
the system has those on. A password field expands none. Chromium does the same
(`render_widget_host_view_cocoa.mm`): it has no correction of words, and quotes
and dashes stay unless a hidden default turns them on. An app has no way to turn
the corrections back on.

Two spaces need nothing: with "Add period with double-space" on, a text view as
the system makes it keeps them too.

Proof: `input_keeps_text` types with real key events. In a desktop session:
`NSH_INPUT_KEEPS_TEXT_CHECK_ONLY=1 cargo test -p nsh-platform-macos --test native -- --ignored`.
Without the patch a text area made `Їжак the “a” — b a  b` of
`їжак teh "a" -- b a  b`; with it every field keeps what was typed. The Electron
app, given the same keys, keeps it too.
