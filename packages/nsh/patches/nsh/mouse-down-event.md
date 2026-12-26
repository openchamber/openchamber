# core: Report a press of any mouse button to Rust components

A view hears any mouse button come up (`onMouseUp`), but only the primary one go down. A component that hands the mouse to something else (a terminal's program, a remote screen) cannot send a middle or a right press.

This adds `EventKind::MouseDown` and `Interactive::on_mouse_down`, the counterpart of `on_mouse_up`, on macOS, Linux, Windows and the web. It has no TSX handler. A secondary button's press is reported before the context menu it asks for. On macOS a Control-click is the right button, as its release is.

The event is internal and uses opcode 100, after `DecorationPress` (98) and `DecorationHover` (99). `Native.java` mirrors the number; Android reports no mouse buttons.

## Tests

- `nsh-platform-linux`, under Xvfb: `input::tests::a_button_press_is_heard_by_the_views_that_listen`
- `nsh-core`, existing, must stay green: `ops::tests::androids_event_codes_follow_the_kinds` and `js::tests::every_event_is_typed_or_internal`
- `nsh-platform-web`: the stand-in page of `a selectable view's selection carries the box around it` in `nsh.test.mjs` answers `elementFromPoint`, which a mouse press now asks for the views that listen. Without it the test stopped at its first mouse press.

Not compiled or run yet. That the press comes before the menu is not tested.
