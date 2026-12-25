# has-focus-visible

Adds Tailwind's `has-focus-visible:` and `group-has-focus-visible:` (also `/name`): the view or one inside it has the keyboard focus and shows it, as CSS's `:has(:focus-visible)`.

Use it for controls that appear on hover. `focus-within:` also holds after a mouse press, so a pressed row would keep its actions on screen once the pointer leaves. Keep `focus-within:` for the frame around a text field.

The core sets the state on the focus and the views around it while `focus-visible:` is on the focus. The platforms report nothing new.

Run `loop engine-test nsh-core --features shader,declarations --lib has_focus_visible`.
