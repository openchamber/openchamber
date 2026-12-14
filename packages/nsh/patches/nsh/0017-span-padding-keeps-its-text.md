# linux: a span's padding stays on the line of its text

A styled span with horizontal padding (an inline code chip) is laid out with an empty attachment at each end (`0012-span-padding-strut`). Pango may break a line on either side of an attachment, so when a chip starts a new line its left padding stays at the end of the line before, and the chip's text starts at the line's edge: 5.6 pt left of where a browser draws it, and every chip after it on that line is off by the same amount.

The padding attachment and the span's character beside it are now one unbreakable range (`pango_attr_allow_breaks_new(FALSE)`, Pango 1.44), as a CSS inline box's padding goes with its content. Breaks before the left padding and after the right one are unchanged.
