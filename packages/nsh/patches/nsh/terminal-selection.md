# base: Select a `Terminal`'s text by cell

A terminal's text is selected by the platform, row by row as text. A wrapped line is copied with a line break in it, the app cannot read the selection, and output that scrolls the rows moves what was selected.

`cellSelection` selects cells instead, as terminals do:

- A drag selects cells, words after a double click, lines after a triple one. Past the edge it scrolls.
- The emulator keeps the selection, so it stays on its text while lines come and go. A wrapped line is copied in one piece.
- Cmd+C copies on Apple platforms. Elsewhere Ctrl+Shift+C does, and Ctrl+C while something is selected, which it then no longer is, so the next Ctrl+C interrupts the program.
- The ref has `selection()`, `clearSelection()`, `selectAll()`, `selectWordAt(x, y)`, `extendSelectionTo(x, y)` and `scrollLines(lines)`; `onSelectionChange` reports what the user selected.

A finger selects nothing by itself: the app calls `selectWordAt` and `extendSelectionTo` from its own gesture. The prop is read when the terminal is made and is off by default.

The rows are a virtual list, so where the pointer is among them comes from the list's `measureScrollPosition`, asked again after each change.

## Tests

`cargo test --lib term::` in `nsh-base`:

- `vt::tests::a_copy_joins_wrapped_lines_and_leaves_out_trailing_blanks`
- `vt::tests::a_selection_takes_wide_characters_whole`
- `vt::tests::a_word_stops_at_its_edges`
- `vt::tests::a_line_is_taken_with_the_lines_it_wraps_over`
- `vt::tests::a_selection_stays_on_its_text_as_lines_drop`
- `vt::tests::a_selection_ends_with_its_screen`
- `pointer::tests::the_line_at_a_point`
- `pointer::tests::the_column_at_a_point`
- `pointer::tests::scrolling_by_lines_stops_at_the_ends`
- `pointer::tests::a_drag_scrolls_past_the_edges_only`
- `pointer::tests::the_columns_a_range_has_of_a_line`
- `pointer::tests::a_drag_keeps_what_it_began_with_as_lines_drop`

Not compiled or run yet. The drag itself, the double and triple clicks and the copy keys need a run in an app on macOS and on Linux.

## TypeScript declarations

- `TerminalCellPosition`: A cell of a `Terminal`: `line` counts from the oldest scrollback line, both from 0.
- `TerminalSelection`: What is selected in a `Terminal` with `cellSelection`, from the first cell to the last.
- `text`: Its text, as a copy gives it.
- `selectWordAt`: Selects the word at a point of the terminal's box: whether there is one.
- `extendSelectionTo`: Selects from the word `selectWordAt` selected to the one at a point of the terminal's box.
- `scrollLines`: Scrolls `lines` lines: back when negative.
- `cellSelection`: Select by cell, as terminals do, in place of the platform's text selection (default false; read when the terminal is made).
- `onSelectionChange`: The user selected cells, or they are selected no longer: `null` for none.
