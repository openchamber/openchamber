# base: Scroll a Tree sideways for long names

With `horizontalScroll`, rows longer than a `Tree` scroll sideways instead of being cut. Left and Right still collapse and expand folders.

The rows' list (`fitWidth`) lies in a horizontal scroll view inside the tree's vertical one. Wheels already go by their axis, so nothing changes in the backends. That inner scroll view is as tall as all the rows, which would put its scroll bar under the last of them, so the tree draws a bar over its own bottom edge: as `scrollbarTheme.horizontal` says, else thin and grey. A theme set for the whole app with `Scrollbar.setTheme` doesn't reach this bar.

`onScroll`, `scrollOffset`, `setScrollOffset` and `initialScrollOffset` give and take both axes.

Needs `0006-list-fit-width` and `0008-tree-scroll`.

Tests:

- `a_horizontal_tree_scrolls_sideways_and_keeps_left_and_right_for_folders`
- `a_large_tree_that_scrolls_sideways_makes_only_the_rows_in_view`
- `a_sideways_wheel_over_a_tree_moves_its_rows_and_a_vertical_one_the_list` (GTK, under Xvfb)
