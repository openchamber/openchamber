# Fit settled TextView table columns to their measured content

The equal-share fit gives narrow columns their natural width before dividing
the remaining room among wider columns. It uses the same 120-point minimum
target, 280-point narrow-viewport fallback, no-wrap cap and rounding as the
React markdown table. The initial width is the largest body cell, with a
separate minimum for the heading. Both measurements use the cell's laid-out
font, padding and inline content.

Layout measures cells at max-content, and headings at min-content, before
asking the grid for its final layout. Definite-width text measurement already
applies fit-content and would give wrapped text the wrong intrinsic width.
The fit runs in the same layout pass as the rows, so a resize does not need a
second render to update wrapping and height.

While a regular table streams, the wrapping grid distributes width in
proportion to how much each column can grow past its minimum. It keeps
the existing word floors and lets the settled fit take over in one layout
pass. Nonwrapping streaming grids, spanning and irregular tables, and
terminal cell tables keep their existing sizing. There is no new TextView
prop. A settled cell wraps at its cap whether or not the table shares the
available width across its columns.

The retry transcript's regression fixture uses 718 points of available width
and body max-content widths of 276.765625, 266.484375 and 199.21875. The final
tracks are 259, 259 and 201 (the last holds the frame's end rule), with a two-line, 67-point HTTP 503 row
both before and after settling. The fixture also checks that a long
unbroken cell wraps at the no-share cap without reaching the next cell.

The grid is always as wide as its columns plus the 2 points the fit reserves
for the frame. The horizontal scroll view lays the grid out again at the width
it first asked for. When that width was a point short, the widest column lost
the point on the second pass and its text wrapped, while the scroll view kept
the one-line height: the next paragraph was drawn over the last row.
