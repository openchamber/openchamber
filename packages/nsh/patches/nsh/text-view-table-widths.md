# Size table columns from the widths React reads

A table that fills its room (`tableFill`) spreads its columns in proportion to
their content. The web engine rounds the width of wrapping text up to a whole
point, which moved the columns by up to 3 pt. Text in the cells of such a table
now keeps the fraction of its width when it is measured without a limit.

React measures headings in a copy outside the table, at the size of the text
around it, and draws them at the table's size. `tableHeadingScale` is the ratio
of the two. A ratio below 1 counts as 1: React lets a heading wider than its
column hang over the padding, but the engine would break the word.
