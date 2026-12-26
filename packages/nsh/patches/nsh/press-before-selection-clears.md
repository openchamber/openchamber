# macOS, Linux: A control hears its press before the press clears a selection

A press outside a selectable view clears its selection. On macOS and Linux the view's `onSelectionChange` heard the empty text before the pressed control heard `onPressDown`. A menu that shows over selected text, and closes when nothing is selected, was unmounted by the press on its own button: the button never heard `onPress`, and every action of the menu only closed it.

The press now comes first, as in a browser, where `mousedown` precedes `selectionchange`. An app can keep its menu open for as long as the press lasts. A press on anything that takes no presses still clears the selection at once, and so does one that starts another selection.

Windows has not been checked.

## Tests

`selectable_view::tests::a_pressed_button_hears_its_press_before_the_selection_clears` in `nsh-platform-linux` needs a display. Without one, as under `loop engine-test`, GTK tests report `ok` and run nothing. After `loop engine-test` has copied the sources:

`loop sh 'cd $TMPDIR/engine-tests && GDK_BACKEND=x11 xvfb-run -a dbus-run-session -- cargo test -p nsh-platform-linux --features dev --lib selectable_view::'`

With the old order it fails with `[SelectionChange, PressDown, Press]`. The macOS half makes the same change in `input.rs` and has no test of its own: only an app package can show it.
