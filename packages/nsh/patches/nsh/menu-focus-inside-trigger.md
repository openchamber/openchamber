# core, web: A context menu asked for on a control inside its trigger opens at that control and gives it the focus back

A row with a context menu often takes no keyboard focus itself: Tab goes to the button inside it. Shift+F10 on that button opened the row's menu, but at the row's bottom corner, and Escape sent the focus to the row. The row takes none, so the focus was lost and the next Tab started from the top of the page.

- `note_focus_origin` also notes a focus on a view inside the trigger, on every platform and whatever opened the popup. Closing gives the focus back to that view while it is still in the trigger. A focus on the trigger itself, or outside it, goes back as before.
- On the web, a menu asked for without a pointer starts at the bottom-start corner of the view with the focus. For a focused trigger that is the same corner as before.

React's menus do both: the event goes out from the focused button, and floating-ui gives the focus back to the element that had it.

## Tests

`cargo test -p nsh-base --test base escape_gives_the_focus_back_to_the_button_inside_a_context_menus_trigger` and `node --test crates/nsh-platform-web/web/nsh.test.mjs`.
