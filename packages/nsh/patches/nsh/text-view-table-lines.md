# Draw a TextView table's frame apart from its inner lines

The grid of a table draws the whole frame, and each cell only the lines
between it and its neighbors: a line above it unless it is in the first row,
and one at its end unless it is in the last column. A cell knows both without
knowing whether more rows will stream in. Before, the cells of the last row
and column drew the bottom and end of the frame, so the frame could not have
another color than the inner lines, as React's chat tables have (80% of the
border color around, 60% inside).

The fit reserves the frame's end line with the grid's border. The last
column keeps its half of the inner line before it, as in a table with
collapsed borders, so columns stay as wide as they were.

`renderTableExpand` lets the app draw the button that expands a table, given
whether the table is expanded. The button keeps its name, its pressed state
and its press.
The row of table buttons is aligned to its top, so the button that expands a
table lines up with the app's buttons when those keep a space below them.

The engine's own fit test still builds its grid with the old borders. The fit
accepts both.
