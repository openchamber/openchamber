# Style strong text in headings and header cells

In CSS, `strong` inside semibold text is heavier than `strong` in prose:
`bolder` in weight 600 gives 900. TextView had one `strong` part for every
place, and `blockquoteStrong` for quotations.

`headingStrong` and `tableHeaderStrong` apply after `strong` in those two
places. Without classes for them nothing changes there. A streaming table
marks its header cells the same way.

A heading or a table inside a quotation has a text color of its own, so its
strong text no longer takes `blockquoteStrong`, which gives it the
quotation's color.
