# Comment quote rectangles

`text-selection-menu` should call `useCommentQuoteRects` under `useHook`. Its pending native selection supplies `readLineBounds`, which returns the current quote's visual line bounds in overlay coordinates. A missing selection or unavailable geometry clears the highlight; distinct wrapped lines remain distinct.

Call `updateCommentRects` when opening the quote editor, and connect `scheduleUpdate` to the owning scroll view's scroll event and the overlay's layout changes. The hook batches these updates into one frame while the editor is open and cancels pending work when it closes or unmounts. The selection owner supplies line geometry because a view's `onLayout` reports its whole box, not the glyph ranges inside the selection.

There is no co-located React test. Integration with the selection producer and overlay is still needed.
