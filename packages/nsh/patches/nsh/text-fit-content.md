# Size wrapping text boxes to fit the available space

For auto-width text with a definite width constraint, use the smaller of the text's max-content width and the available width. Measure the wrapped height at the constraint. A box that fits its natural width takes that width and needs no second measurement.

A stretched text is first measured at its known width, then asked for its natural width. Unless the engine breaks lines greedily, which the web's does not claim, that typeset every new one-line text twice, and `work_counts_tell_the_work_a_step_did` in `nsh-testing` failed. `one_line_size` takes the first size as the natural one when it is too low for a second line. Texts with several styles, attachments, a clamp, a line break or an exact width are still measured twice.

The layout box and its glyph widths are independent. This rule lives in the shared Taffy leaf measurement; platform engines still report their own line breaks, heights, and glyph extents. Explicit widths, min-content queries, no-wrap text, and editable field sizing keep their existing paths.

The regression mounts a padded, capped flex container. A short label stays at its natural width, and a wrapped paragraph fills the available width even when neither line is that wide. `a_stretched_text_of_one_line_is_measured_once` counts the measurements.
