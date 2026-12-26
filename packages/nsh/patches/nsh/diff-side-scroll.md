# base: Tell an app how a diff scrolls sideways

A `DiffView`'s text scrolls sideways in scroll views of its own, one per side. An app could not tell that a line is wider than the view, so a diff as tall as its rows had no horizontal scrollbar: nothing showed that code goes on past the edge.

- `onSideScroll({ offset, contentWidth, width })` reports how far the text is scrolled, its width and the width it shows in, both without the gutter. It comes once the view is laid out and again when one of them changes.
- The ref's `setSideScroll(offset)` scrolls the text there at once, as far as it goes.
- The split sides are as wide as the wider and scroll together, so one report and one offset serve both.
- While lines wrap, and in a terminal, `contentWidth` equals `width`.

The bar itself is the app's. It has to stay at the bottom of the app's own scroll view while a long diff passes, and the diff's box ends above it.

With `textPadding` set, the text now ends that far from the longest line, as it starts that far from the gutter. The longest line is the longest one shown, measured as it is drawn: collapsed lines do not count, and CJK and emoji take their real width instead of two columns. Before it ended two columns and 8 points after it, so code that fits scrolled by up to 15 points and would have shown a bar. Without `textPadding` nothing changes.

The one column of a unified diff now has an element ref, the new side's.

It needs `diff-scroll-to-position.patch` and `diff-rows-in-outer-scroll.patch`, whose lines it sits beside.

## Tests

OpenChamber's `tests/ui/inline-diff.test.tsx` scrolls a unified diff sideways from the app and reads the report.
