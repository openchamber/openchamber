# components/chat/column/useTimelineReveal.ts

NSH port: `src/ported/components/chat/column/useTimelineReveal.ts`. Same export, returns nothing; two new parameters, and the `TimelineScrollMetrics` type.

## Replaced

| React | NSH |
|---|---|
| `timelineRootRef: RefObject<HTMLDivElement>` | `RefObject<ViewRef>`; still only checked for presence, as React returns without a root |
| `root.setAttribute('data-timeline-reveal', 'pending')`, `root.removeAttribute(…)` (CSS hides the pending timeline) | new `onRevealPendingChange(true)` / `(false)` at the same two points; the owner hides the timeline while pending. Read through a ref, so a new callback each render does not restart the reveal |
| `scrollRef.current.scrollHeight`, `clientHeight`, `scrollTop` | new `scrollMetricsRef`: the owner keeps the list's latest `contentSize.height`, `size.height` and `offset.y` from `onScroll`, `onContentSizeChange` and `onLayout`. No metrics yet: the frame counts as height −1, as React's missing node |
| `node.scrollTop = end` | `scrollRef.current.scrollTo({ y: end, animated: false })` (`ListRef` or `ScrollRef`) |
| `window.requestAnimationFrame`, `window.setTimeout` | NSH's global `requestAnimationFrame` and timers |

The gate protocol (close in a microtask, reveal at once with no holders, else on empty or after `capMs`), two stable frames, the 300 ms cap, the one-point end tolerance and the cleanup are React's.

## Not ported

React's `scrollTop` write is read back in the next frame; NSH's offset arrives with the next `onScroll`, so a frame before it can ask for the same end again. It moves nothing.

## Depends on

- `components/chat/timelineRevealGate.ts` (shared module, unchanged).

## Tests

packages/ui has no test for this module.

## Importers

- `components/chat/column/ChatViewport.tsx`: passes the timeline root, the transcript list's ref and metrics, and hides the timeline while pending.
