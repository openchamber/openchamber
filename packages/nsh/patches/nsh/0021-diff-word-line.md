# base: Mark a changed line from its first change to its last

Web diff views built on Pierre can mark the words of a changed line as one range, from the first changed word to the last (`lineDiffType: "word-line"`). `DiffView` has no such mode. It also leaves a line unmarked when more than 70% of it changed, and pairs a change's lines by similarity, so an app ported from such a view marks different words, or none.

This adds `inline="wordLine"` (Rust `DiffInline::WordLine`):

- Each side of a pair has one range at most. It is marked however much of the line it covers. Lines over 1,000 UTF-16 units have no range.
- Words split as the web's `diff` package splits them: runs of Latin letters, digits and `_`; any other character is a word of its own. Several shortest edits can end at different words, so the search takes the same one as that package.
- A change's lines are paired by place. When one side has more lines, the shorter side's block moves to where its lines are more alike by at least 0.5 a pair. The lines left over stay alone before and after. Split and unified rows follow the same order.

A patch without context lines can have hunks that touch. `DiffView` joins those into one change, so their pairs can differ from Pierre's, which pairs each hunk alone.

Other modes keep their pairs, ranges and rows.
