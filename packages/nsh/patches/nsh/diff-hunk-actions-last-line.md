# base: Put a diff's hunk actions on the last line of their change

A `DiffView` draws `renderHunkActions` at the top of a change's first line. A web diff such as Pierre's puts them on its last line, where the reader ends. An app can't move them there itself: the view makes the actions only while the row they belong to is near the viewport, so those of a change taller than the view were gone by the time its end showed.

This adds `hunkActionsHeight`, how tall the app's actions are in points. Given it:

- The actions belong to the change's last added line, or to its last deleted line when it adds none. They are made while that line is among the rows made.
- They are centred on that line, a wrapped one included, and stay 2 points inside the rows, so the first and the last line of a diff don't cut them.
- In a split diff, the actions of a change that only deletes are at the right of the old side.

Without it nothing changes. A terminal keeps its own row for the actions either way.

## Tests

`cargo test -p nsh-base --lib diff::view` and `cargo test -p nsh-base --test base hunk_actions`.
