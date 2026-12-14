# Chat table overflow

`src/ported/hooks/useChatTableOverflow.ts` replaces three DOM refs, a scroll
listener, and the resize observer with one `Scroll` callback. Call the hook
under `useHook`; connect its `onScroll` to the horizontal scroller and use
`overflow.start` and `overflow.end` to draw logical edge fades. As in the
native scroll shadow, the magnitude of the reported offset is the distance
from the inline start. The shared edge calculation keeps React's one-point
tolerance. Intermediate offsets with the same visible edges do not queue a
render.

`markdown-table` supplies `enabled` only for a settled table in the main chat.
It owns this scope because its renderer knows where the table is mounted. No
React test directly exercises this hook.
