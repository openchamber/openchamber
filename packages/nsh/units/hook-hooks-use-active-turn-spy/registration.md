# Active turn scroll spy

`src/ported/hooks/useActiveTurnSpy.ts` exports `useActiveTurnSpy`. React's `hooks/useChatTimelineScroll.ts` uses it for the active turn callback; the native timeline controller used by `chat-viewport` and `message-list` should supply the native source.

- Keep a stable `ActiveTurnScrollSurface` per transcript. Its `snapshot()` reads a reactive value combining `Scroll.onScroll` (`offset.y`, `size.height`, `contentSize.height`) and content-relative turn positions in display order. Update positions on row layout or structural edits; nested row coordinates must be normalized to the transcript's content origin. Virtualized callers should use their list's positions, not just whichever views are mounted.
- Read the hook under `useHook`. It coalesces viewport and row changes to one animation frame; report `layoutAnimating` while a layout transition is in progress, and publish a final snapshot on settle. Dispose or replace the surface when switching transcripts.
- Matching `scrollSpy.ts`, the hook selects the turn crossing the middle of the viewport, anchors to the final turn near the bottom and emits only when the selected turn changes. An empty transcript does not emit a new turn. The tests map all four geometry cases from `scrollSpy.test.ts` to content-coordinate values.
