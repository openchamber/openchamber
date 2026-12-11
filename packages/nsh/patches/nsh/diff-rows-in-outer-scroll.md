# base: Make only the rows in view of a diff as tall as its rows

A `DiffView` picks the rows to make from its own scroll. One as tall as its rows, in a scroll view of the app's, never scrolls, so it makes every row. A page of many diffs, one under the other, makes every row of all of them.

The view now makes the rows that the scroll views around it show. The app does nothing for it.

- A scroll step that stays within the rows made changes no row.
- A diff further than a viewport out of view makes no rows. One that comes closer has its near rows made before it shows.
- Before its place is known it makes 40 rows.
- The rows of a text selection stay made, from its first line to its last.

The full height never depended on the rows made: it comes from the texts, the columns they wrap at and the annotations, which are always mounted. So scrolling changes no height.

## Why not a list in its parent's viewport

NSH's lists already follow the scroll view around them (`viewport="parent"`). A diff's row is spread over a gutter and one or two texts that scroll sideways, so a list would have to replace the view. A hidden list that only reports the range was the other way. A scroll view that holds such a list gives up keeping its place through a resize (`resize_anchor.rs`), which would move every page with a diff in it.

So the core's watches get two kinds of their own: `watch_viewport`, the part of an element the viewports around it show, and `watch_selection`, where the ends of the text selection are in it. Both read the core's layout at the end of a commit, so what they change goes out in the same batch. No platform changes.

## What stays as it was

An app that sets the view's height from `onScroll` sets it a commit after the rows wrap at a new width. The content below moves in that commit.

## Tests

`cargo test -p nsh-core --lib part_in_view`, `a_view_s_part_in_view`, `a_text_selection_s_ends`, and `cargo test -p nsh-base --lib diff::controller`.

OpenChamber's `tests/ui/inline-diff.test.tsx` drives a diff of 3000 lines in the app's own scroll view, headless.
