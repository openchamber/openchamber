# components/chat/column/useColumnHistory.ts

NSH port: `src/ported/components/chat/column/useColumnHistory.ts`. Same export and return fields, plus `onHistoryScroll`.

## Replaced

| React | NSH |
|---|---|
| `scrollRef: RefObject<HTMLDivElement>`, `scrollNode: HTMLElement \| null` | `RefObject<ListRef>`, `ListRef \| null`: the transcript is a native `List` |
| `scrollNode.addEventListener('scroll', …, { passive: true })` while `scrollNode` exists | returned `onHistoryScroll`, which the transcript list takes as `onScroll`; it calls the controller's `handleHistoryScroll` only while `scrollNode` is set |
| `window.setTimeout` / `window.clearTimeout` | the global timers (the window seam makes them the same functions) |

The reply-command and subagent-report filtering, the 3 s history trim while pinned, the `browsing` retain while not pinned and around `loadHistoryUntilMessage`, the load-older button and the active-turn ref are React's code unchanged.

## Depends on

- `components/chat/hooks/useChatTimelineController.ts` is hand work (it reads `scrollRef`'s DOM node). This module imports its port from `src/ported/components/chat/hooks/useChatTimelineController.ts`, the path beside it, which does not exist yet: until it lands this file does not type-check, and its scroll and anchor behavior is that port's.
- `sync/sync-context.tsx` (`useSessionStartTimes`, `useSessionMessageLoader`) is packages/ui's own, run through the hooks layer and the window seam.
- `MessageListHandle` (type only).

## Not ported

Nothing in this module itself.

## Tests

packages/ui has no test for this module.

## Importers

- `components/chat/ChatContainer.tsx`: passes the transcript list's ref as `scrollRef` / `scrollNode` and `onHistoryScroll` to its `onScroll`.

## Lifted for check-imports

These packages/ui reads reach the sync layer's per-event modules (`tools/shared-ts/check-imports.ts`), so the hook takes them from its host instead of importing them; the types stay `import type`. The NSH app passes native counterparts, a test may pass packages/ui's own functions.

- `sessionStartTimes` stands for `useSessionStartTimes(effectiveSessionDirectory)` (`sync/sync-context.tsx`); the host builds it from the native session rows' `created`.
