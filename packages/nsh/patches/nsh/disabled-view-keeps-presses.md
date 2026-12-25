# disabled-view-keeps-presses

A press on something inside a disabled view does nothing, as in a browser's disabled `fieldset`.

The keyboard already passed over everything in a disabled view, and screen readers read it as disabled. A pointer still pressed the buttons in it, because each view was asked only about itself. In the agent settings a colour could be chosen while the form was loading, although its button said it was disabled.

`pick_press` now drops what it found whenever it meets a disabled view further out, so only the views around the outermost disabled one can get the press. The page's `pickPress` follows the same rule through `pastDisabled`. A pressable card around a disabled view still hears the press.

- The links of a text and the press of an input follow the rule too. A browser's `fieldset` leaves links alone. Here the keyboard could not reach them either.
- In a page, a button in a disabled view does not show its `active:` look. macOS, Linux and Windows still show it for the time of the press.
- Hover, the wheel, touches, pans and context menus stay as they were.
- iOS and Android find the pressed view on their own and are unchanged.
- The test host refuses `press` and `longPress` with `ERR_NSH_TEST_DISABLED`. A dialog presented from inside a disabled view stays pressable, since the page draws it over the window.

Run `node --test crates/nsh-platform-web/web/nsh.test.mjs`, `cargo test -p nsh-core a_disabled_view_keeps` and `cargo test -p nsh-testing a_disabled_view_keeps` on the materialized engine.
