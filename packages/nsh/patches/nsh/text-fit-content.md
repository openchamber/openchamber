# Size wrapping text boxes to fit the available space

For auto-width text with a definite width constraint, use the smaller of the text's max-content width and the available width. Measure the wrapped height at the constraint. A box that fits its natural width takes that width and needs no second measurement.

The layout box and its glyph widths are independent. This rule lives in the shared Taffy leaf measurement; platform engines still report their own line breaks, heights, and glyph extents. Explicit widths, min-content queries, no-wrap text, and editable field sizing keep their existing paths.

The regression mounts a padded, capped flex container. A short label stays at its natural width, and a wrapped paragraph fills the available width even when neither line is that wide.
