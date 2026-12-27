# base: A patch's separators stand only for hidden lines

With `topSeparator` off, [the first patch](0011-diff-top-separator.md) left out only the separator above a first hunk at the file's first line. The Walkthrough joins the changes of a file in the order it tells them, so a hunk can stand earlier in the file than the one before it, or follow on from it. `@pierre/diffs` counts no hidden lines there and draws nothing; `DiffView` drew an empty row.

- `topSeparator` off: a hunk has a separator only when lines of the file are hidden between it and the hunk before it (or the file's start). The `gap` indices stay the same.
- `topSeparator` on: every hunk has its separator, as before.
