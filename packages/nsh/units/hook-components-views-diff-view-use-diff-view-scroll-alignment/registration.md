# useDiffViewScrollAlignment

`src/ported/components/views/diffView/useDiffViewScrollAlignment.ts` is for `components/views/DiffView.tsx` (`diff-view`). Call it through `useHook`.

`getFileSection(path)` returns the file header's current top in the scroller's content coordinates, rather than an HTML element. The native diff viewport adapts its scroll ref, current offset, content layout events and reader inputs as `DiffAlignmentScroller`. `observe` reports a changed offset or layout as `moved` and reports wheel, touch, navigation keys, pointer or focus input as `readerInput`. The latter ends the hold, even if the viewport has not moved yet. This replaces `diffContentRef` and the DOM listener in `heldScroller.ts`.

The native port keeps the 1px threshold, 10-second quiet period and 20-second limit. It retries a late scroller or section, corrects layout or other programmatic scrolls during the hold, and keeps the first resolved comparison key. A different comparison or request scope clears the hold and unpins the header. The owner supplies geometry and subscriptions; no DOM observer or cross-scroller reveal is used.
