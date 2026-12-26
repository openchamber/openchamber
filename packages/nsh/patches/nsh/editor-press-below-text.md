# Take presses below the editor's last line

An editor taller than its text now takes a press in the empty room below the last line. The press focuses the editor and puts the caret at the end of the last row, as browsers' text areas and CodeMirror do. A drag that starts or ends there reaches the same place.

The box that takes the text's presses was only as tall as the rows, so a press below them reached nothing and focus went to the page. It now fills the viewport. The painted rows, the scroll range and what is under the pointer still end with the text.

An editor with `minRows` or `maxRows` keeps its natural height, so the viewport cannot feed back into the measurement used to size the editor.

## Tests

- `nsh-base`, `tests/base/editor.rs`: `a_press_below_the_last_line_puts_the_caret_at_the_end`, with and without line numbers and soft wrap
