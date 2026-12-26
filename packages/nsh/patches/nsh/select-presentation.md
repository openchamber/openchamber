# base: A select's list at its trigger on touch screens

React's select opens a small list at its field on a phone too. NSH's `Select` made a sheet at the bottom of every touch screen, and an app could not choose, while `Menu` has `presentation` for that.

`Select` takes the same `presentation`: `"auto"` (the default, as before), `"popover"` or `"sheet"`. As a popover the list on a touch screen follows everything `Select` says of the desktops' popup: placement, collision boundary and padding, the starting and ending looks. Only `cover` stays with the desktops. It has no backdrop, so a press outside closes it and goes on to what is under it, as React's does (`modal={false}`). A row is still chosen by a tap, not as the finger goes down, so the list scrolls under it.

The app closes the software keyboard as a list opens on iOS and Android (`closeKeyboardFor` in `src/ui/select.tsx`): in a dialog the popup's room does not end at the keyboard.

It is read once, when the select is made. The app never asks for `"sheet"`, and on a desktop that sheet does not give the focus back. `Combobox` and `DatePicker` share the popup and stay as they were.
