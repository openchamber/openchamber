# base: No separator above a patch's first hunk at the file start

A `DiffView` showing a patch puts a separator (the hunk's header) above every hunk. A view whose separators stand only for hidden lines, as `@pierre/diffs` draws them, has none above a first hunk that starts at the file's first line: nothing is hidden there, and the empty row adds 24 pt above the code.

- `topSeparator` (on by default): when off, a file's first hunk that starts at line 1 on both sides has no separator row above it. Separators between hunks and above later first hunks stay, with the same `gap` indices. [A later patch](diff-separators-hide-lines.md) leaves out those that hide no lines too.
