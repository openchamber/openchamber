# core: A list as wide as its widest row

A list lays every row out at its own width, so names longer than a narrow sidebar are cut, and a horizontal scroll view around the list has nothing to scroll.

`fitWidth` (Rust `ListLayout::fit_width`) makes a list as wide as its widest row, and every row as wide as the list, so a selected row's fill reaches the end. It is for a list with `viewport="parent"` in a horizontal scroll view inside the vertical one that scrolls the rows.

A cell is first laid out with no width limit to see how wide its row is, only when its content changed. The list keeps the width of each row it has rendered, also after the row scrolls away, through insertions and moves, and forgets it when the item goes. The widest is the width of the list's spacer. Lists without `fitWidth` do none of this.

Rows not rendered yet have no known width, so the list can grow as it scrolls down, as a browser's virtualized list does.

Tests:

- `a_fit_list_is_as_wide_as_its_widest_row_and_remembers_it`: a row scrolled away still counts, a renamed one counts as it is now.
- `a_fit_list_forgets_the_width_of_a_removed_row`: removals, a move by key, and a shorter list.
- `a_fit_list_lays_its_rows_out_at_its_widest_ones_width`: the whole layout, in the two scroll views.
- `a_fit_lists_rows_are_allocated_the_widest_rows_width` (GTK, under Xvfb): the widgets get that width, past the scroll view's.
