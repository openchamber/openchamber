# base: Style the line between a split diff's sides and its empty halves

`DiffView` always drew a 1 px line in the theme's `border` color between the sides of a split view, over any style of the app's. The gutter's cell beside an empty half had no part, so only its default fill could show. An empty half was one box per row, so a pattern started again on every row.

This adds two parts to `DiffViewClasses` and `DiffViewStyles`: `sideOld` (the old side, whose right border is that line) and `gutterFiller`. The `filler` part's boxes now start and end at whole steps of 40 px from the top of a run of empty rows, each row showing its share, so a pattern whose period divides 40 px goes on from row to row. A box over the whole run would be simpler, but Apple platforms unroll a repeating gradient over its box for every row. Without styles of the app's a view looks as before.
