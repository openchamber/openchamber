# Scrolling

`scroll.ts` has the scrollbar that shows while scrolling, `scrollable`, and `onScrollDragStart` and `onScrollDragEnd` of a finger. With `axis="horizontal"` the scrollbar's thumb also follows the mouse, and a press beside it moves by one view.

- `overflow-hidden` on a `Scroll` only clips its corners, as in the engine. It keeps scrolling. `scrollable={false}` stops it.
