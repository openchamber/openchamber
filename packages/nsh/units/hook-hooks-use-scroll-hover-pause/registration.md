# Scroll hover pause

The `message-list` port calls `useScrollHoverPause` under `useHook`. Use `paused` to suppress pointer hit-testing in transcript content while leaving the outer scroller active. Feed `onScroll` only from that scroller, and feed its wheel deltas with the nested-scroller and held-button facts from the host. A wheel that originated within a vertically scrollable child must be marked nested even at the child's end. NSH's wheel payload carries deltas but neither its source view nor the pressed button, so the transcript owner must supply those facts. Forward motion deltas and press, release, or cancel events even during the pause.

The controller uses one monotonic clock for the 100 ms wheel-to-scroll window and clears a pause 150 ms after the last matching scroll. The ported tests cover timer reset, unrelated scrolls, nested and horizontal wheels, real versus stationary moves, held buttons, and disposal without DOM events.
