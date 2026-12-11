# base: Make only the rows in view of a diff as tall as its rows

A `DiffView` picks the rows to make from its own scroll. One as tall as its rows, in a scroll view of the app's, never scrolls, so it makes every row. A page of many diffs, one under the other, makes every row of all of them.

The view now makes the rows that the scroll views around it show. The app does nothing for it.

- A scroll step that stays within the rows made changes no row.
- A diff further than a viewport out of view makes no rows. One that comes closer has its near rows made before it shows.
- Before its place is known it makes 40 rows.
- When the backend reports selection endpoints, the rows between them stay made. NSH 0.9.0 sends them through `keep_rendered` on macOS, iOS, Android, Linux, Windows and in the headless backend. The web backend does not send them.
- A zoomed ancestor's viewport is converted back to diff points before picking rows.

The full height never depended on the rows made: it comes from the texts, the columns they wrap at and the annotations, which are always mounted. So scrolling changes no height.

## Navigation

When the diff fits at its laid-out height, `goToHunk`, `nextHunk`, `previousHunk`, `scrollToFile` and `setScrollOffset` reveal a point in the surrounding scrollers instantly. The target sits outside the diff's own scrollers, so the split sides keep their horizontal offsets. A ruler can pass `hunkBounds()`'s `bounds.y` into `setScrollOffset` as it does for a diff with its own scroll.

In this mode, `scrollOffset().y` and `onScroll.offset.y` give the top of the surrounding viewport in diff points, clamped to the diff's content. `scrollOffset().x` stays zero. `onScroll` keeps reporting the diff's own layout and content sizes. Change navigation uses the surrounding viewport's actual interval, including when the diff is partly offscreen.

## Why not a list in its parent's viewport

NSH's lists already follow the scroll view around them (`viewport="parent"`). A diff's row is spread over a gutter and one or two texts that scroll sideways, so a list would have to replace the view. A hidden list that only reports the range was the other way. A scroll view that holds such a list gives up keeping its place through a resize (`resize_anchor.rs`), which would move every page with a diff in it.

So the core's watches get two kinds of their own: `watch_viewport`, the part of an element the viewports around it show, and `watch_selection`, where the ends of the text selection are in it. Both read the core's layout at the end of a commit, so what they change goes out in the same batch. No platform changes.

## What stays as it was

An app that sets the view's height from `onScroll` sets it a commit after the rows wrap at a new width. The content below moves in that commit.

## Tests

`cargo test -p nsh-core --lib part_in_view`, `a_view_s_part_in_view`, `a_text_selection_s_ends`, and `cargo test -p nsh-base --lib diff::controller`.

OpenChamber's `tests/ui/inline-diff.test.tsx` drives a diff of 3,000 lines in the app's own scroll view, including change navigation and an offset from the ruler.
