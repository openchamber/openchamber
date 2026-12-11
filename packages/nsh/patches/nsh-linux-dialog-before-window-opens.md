# Linux: show a dialog presented in the same commit that opens its window

On Linux, a `<Modal>` rendered in the same commit that opens its `<Window>` never shows. A dialog open on a window's first render hits this: a startup dialog, onboarding, an update prompt. The window opens empty and the dialog has no drawn box and no text.

The core sends the dialog's `ModalConfig { window }` and inserts it before the command that opens the window. `navigation::present` resolves the host through `window_of`, which falls back to the main window while the named window is not open yet, so the dialog goes under `surface.root`, the hidden host window under Window Model v2. `window::open` never moves it afterwards. At the end of the batch `raise_modals` → `keep_last` calls `insert_before` on the window's root without unparenting, and GTK refuses it ("Can't set new parent NshView … which already has parent NshView …"), so the dialog stays in the hidden host for good.

The macOS and Windows hosts already handle this order: their `window::open` calls `navigation::window_opened`, which moves such dialogs into the new window's root.

## The fix

- `navigation::window_opened(surface, window)` (the same step as on macOS and Windows), called from `window::open` right after the window is registered (before `set_attributes`): every presented modal whose `window_of` is now this window leaves its old parent and goes into the window's root, in presentation order, is sized to it, and the focus scoping is redone. The main-window focus `present` took for it goes back to the main window; nothing in the new window had the focus.
- `keep_last` unparents a widget that is under another parent before `insert_before`, so raising the modals can no longer leave one stuck where GTK refused to move it.

Tests: `window::tests::a_dialog_presented_before_its_window_opens_shows_in_it` presents window root 40 and dialog 50 (`ModalConfig { window: 40 }`) before opening window 40, then checks that the dialog is in window 40's root, drawable once the window shows, and still there and last after a second batch's `raise_modals`. `navigation::tests::raising_a_modal_moves_it_from_another_root` checks the `keep_last` move directly.

## What to verify

- A `<Window>` whose first render shows a `<Modal>`: the dialog draws in that window, takes clicks and the keyboard, and Escape closes it when `closeOnEscape` is set.
- No "Can't set new parent" GTK warning in the log while it opens or on later batches.
- A dialog opened later, from an already open window, still shows over that window; a dialog of the main window still shows there.
- Closing the dialog gives the focus back inside its window.

For OpenChamber: `patches/nsh/series` applies this patch last, as `../nsh-linux-dialog-before-window-opens.patch`, so the app's Linux build carries it.
