# core, web: A press outside an open context menu gives the focus back to the row it was opened on

A right click on a row focuses the button in it and opens the row's menu. A press outside closes the menu as the pointer goes down, while the button still has the focus, so the engine saw nothing to give back. The `mousedown` that follows then took the focus from the button, as a press outside every Tab stop does (`web-press-moves-focus`). Nothing had the focus, and the next Tab started from the top of the page.

- `focus_back_if_free` also sends the focus to a view inside the trigger that had it when the menu opened and still has it.
- On the web, a stop that a press gives the focus to keeps it when the press lands outside every stop (`pressBack`). On selectable text the browser's own press takes the focus first, and the stop gets it again after that unless another element took it.

A press on another Tab stop moves the focus there, as before.

React's menus (floating-ui) give the focus back to the element that had it.

## Tests

`cargo test -p nsh-base --test base a_press_outside_gives_the_focus_back_to_the_button_inside_a_context_menus_trigger` and `node --test crates/nsh-platform-web/web/nsh.test.mjs`.
