# Linux: Compose in tests, and a chip that is selected

Follows `0006-input-decorations-linux.md`. Not upstream yet.

## What and why

**`app.compose` on Linux.** The test step that plays an input method ran headless, on macOS, iOS and Android, so nothing could test an input method in the port's composer on Linux. It now composes in the focused input through GTK's own plumbing: `TestIm`, a `GtkIMContext` registered on the `gtk-im-module` extension point, takes the place of the user's in that input. It is in test builds only (`dev`).

It behaves as a Korean input method does: what is composed is committed when GTK resets it or the focus leaves. With X11's real keys, a typed character takes the place of what is composed, Return commits it, Escape drops it and Backspace shortens it.

**A chip that is selected.** GTK draws selected text in the selection's color whatever its tags say, so the one character that keeps a chip's room showed behind its label. That character is now an eighth of the font's size, in a line made as tall as the text's again.

## Tests

In the crate, with a display: `GDK_BACKEND=x11 xvfb-run -a dbus-run-session -- cargo test --features dev --lib text_decorations::`

- `a_selected_chip_shows_nothing_of_its_text`: the pixels of a selected chip without a label hold none of the text's color.
- `a_chip_leaves_its_line_as_tall_as_it_was`: alone on its line and beside text, the line keeps its height and the text below its place.
- `a_real_mouse_hovers_and_presses_a_chip` (`dev`): the X server's own pointer (XTest) goes over a chip, clicks it, and presses it and lets go beside it. What the input sends comes from its controllers.
- `what_is_composed_is_committed_when_gtk_resets_it`.

In the port: `nsh test --target linux tests/ui/composer.ime.test.tsx`.

## What to verify

- That an eighth of the size is too small to see on a screen with a scale of 2.
- What `app.compose` cannot play: an input method of its own with candidates, and reconversion.
