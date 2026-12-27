# core: Keep a right-to-left scroll view's distance from its right end when it is resized

A horizontal scroll view laid out right to left starts at its right end and keeps its distance from it when its content changes width. A change of its own width was left out: offsets count from the left, so the end moved and the offset stayed. A right-to-left table with cell wrap off lost its first columns when the panel beside the chat opened, and did not get them back.

The view now remembers the offset of its right end, the content's width less its own, and scrolls by the change in it, whichever width changed. A user who scrolled stays as far from the right end as before, as in a browser's `direction: rtl`, or stops at the left end when less room is left to scroll.

A view still at its start goes to the new right end outright. Hosts round offsets, and a panel dragged through many widths would add up the steps' errors.

Hosts clamp the offset as soon as they know the new sizes. A scroll towards the left is therefore sent before the view's frame and content, and one towards the right after them. A scroll sent after the clamp would move the view twice. When the view and its content both grow, the content goes first, as for lists: the grown view over the old content would clamp the offset.

The app's own scroll or `reveal` in the same commit goes after the view's and wins.

Left-to-right scroll views and lists, which mirror their own offsets, are unchanged.

## Tests

`cargo test -p nsh-core --features shader,declarations --lib right_to_left`. OpenChamber's `tests/ui/table-scroll-direction.test.tsx` resizes tables in both directions, headless.
