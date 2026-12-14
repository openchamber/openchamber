# BTW transcript follow

The `btw-panel` port uses `useBtwTranscriptFollow` under `useHook`. Register the native list handle and a live scroll-position reader; unregister with `registerList(null)` upon removal. Feed its `onScroll` from the list, `onTimelineDataChange` from measured content growth (including streamed text and footer changes), and `onRowExpand` before an expanding row changes the scroll geometry. The list owner supplies release/resume if it also manages end pinning; leave its independent auto-follow disabled otherwise.

The native handle replaces the DOM scroller and scroll events, the explicit row callback replaces bubbling DOM events, and the measured content notification replaces the engine's total-size listener. The four React scenarios are ported to tests of the same controller the hook uses.
