# Web: render Input decorations in an inline editor

Follows `0001-input-decorations.md` and `0005-input-decorations-core.md`.

A multiline input that supplies `decorations` uses an editable textbox with noneditable inline widgets. The widgets
hold the original range text and draw the label and icon through CSS. Text, widgets, and the caret share the browser's
layout. A DOM selection maps to UTF-16 offsets into the original text. The clipboard and the textbox's accessible
value expose that text.

An empty list opts in at mount, before the first keystroke. The browser edits the DOM for typing and IME; decoration
updates wait for composition to end. Converting typed text into a chip creates a native Undo step. Undo and Redo
read the restored DOM, including after the editor has pruned older snapshots. A different controlled value creates
a new editing host and history.
The caret uses the final line's filler for geometry without adding to the value.

Run `node --test crates/nsh-platform-web/web/inline-input-browser.test.mjs` on the materialized engine. Chromium
exercises the real browser editing and accessibility protocols. Set `NSH_WEBKIT_DRIVER` to the entry point of an
installed Playwright driver to run the WebKit regressions and native history sweep. Nothing in the runtime uses
Playwright.
