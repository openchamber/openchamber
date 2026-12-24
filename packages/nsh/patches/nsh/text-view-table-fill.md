# Let a TextView table fill its room and hold the app's own cells

`tableFill` spreads a settled table over the whole width there is, as React's
tables in a card (`width: 100%`). The columns come out as a browser makes
them: the body cells' widths are widened in proportion to the room, fitted as
any other table's, then widened again to take the whole room. A heading keeps
the padding it would have without the two overrides below, as React measures
headings outside their row.

The `tableFirstCell` and `tableLastCell` parts style the outer cells of every
row, so a table without a frame can drop its outer padding.

With `tableBlockCells`, a cell that is one custom node (`renderCustom`) holds
what the app renders as a block, as a cell of images already does. On a line of text, a chart would
add the line's descent to the row.
