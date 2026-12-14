# base: A cell wrap setting for a text view's tables

A `TextView`'s table cells always wrap their text. Each column shrinks to a floor of about half its content (10 to 30 rems) before the table scrolls, so a wide cell wraps to two lines or more. A chat that lets the reader turn cell wrapping off for every table, where each cell stays on one line and the table scrolls sideways instead, can't get there through parts: the floors are computed inside the view.

- `tableCellWrap` (on by default): when off, the grid's texts don't wrap (a line break inside a cell still starts a new line), and each column's floor is the estimated width of its widest cell line plus the cells' padding, without the 10 to 30 rem clamp. A table wider than the view then scrolls in its existing horizontal scroll view. This applies to the table built while streaming too.
- `deferTableActionsWhileStreaming` (off by default): when on, the view keeps its incremental table renderer during a stream and mounts the app's table actions when the document settles.

With the prop at its default, floors and wrapping are what they were. A terminal's tables are drawn with box characters and don't read the prop.
