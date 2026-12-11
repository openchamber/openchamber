# base: Scroll a Tree sideways for long names

With `horizontalScroll`, rows longer than a `Tree` scroll sideways instead of being cut. Row content must not wrap or shrink. `horizontalScroll` is read when the tree is made. Left and Right still collapse and expand folders.

The rows' list (`fitWidth`) lies in a horizontal scroll view inside the tree's vertical one. Wheels already go by their axis, so nothing changes in the backends. That inner scroll view is as tall as all the rows, which would put its scroll bar under the last of them, so the tree draws a bar over its own bottom edge: as `scrollbarTheme.horizontal` says, else thin and grey. A theme set for the whole app with `Scrollbar.setTheme` doesn't reach this bar.

`onScroll`, `scrollOffset`, `setScrollOffset` and `initialScrollOffset` give and take both axes. A scroll request made while hidden applies after the first visible layout binds and measures the rows, including when there are no rows or no horizontal overflow.

Needs `0006-list-fit-width` and `0008-tree-scroll`.

Tests:

- `a_horizontal_tree_scrolls_sideways_and_keeps_left_and_right_for_folders`
- `a_large_tree_that_scrolls_sideways_makes_only_the_rows_in_view`
