# message-list registration

### packages/nsh/harness/Harness.tsx

```ts
import { MessageListFixture } from "./fixtures/message-list";
  ["message-list", MessageListFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { MessageListFixture } from "./message-list";
  ["message-list", MessageListFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/MessageList.tsx": {
      "module": "src/ui/message-list.tsx",
      "exports": {
        "default": "MessageList",
        "MessageListHandle": "MessageListHandle"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| message-list | `components/chat/MessageList.tsx` | `src/ui/message-list.tsx` | One NSH `List` row per display message, each drawn by the `chat-message` unit (the component React's native-row parity tests compare against), with the history header, pending workflow approvals and the footer around them. User prompts are the list's sticky headers when `stickyUserHeader` is on; the list opens at the end and follows it within 40 pt (React's at-end band) until the end pinning is released. The imperative handle and `registerList` work on the list's own index and measured scroll position. Not ported: the DOM transcript engine (`TranscriptList`, `NativeRowRenderer`, `RowView`, `IslandHost`), the turn-level row model of `useTimelineRows` (activity folds, step slices, fold motion, `RowsSnapshot`, `LiveTailSource`): rows are per message, not per turn part; `useScrollHoverPause` (the list's native scrolling owns hover); `DelegatedTooltip` (each row's native tooltip); `TranscriptSelectionMenu` (a slot until the native text range API exists, `units/message-list/native-calls.md`). `MessageList.navigation.test.tsx` tests DOM island reuse and the DOM anchor hold, which have no NSH counterpart; `useMessageListHandle.replyStart.test.tsx` maps to `findPreviousReplyStart` and `scrollToReplyStart` over `replyStarts`. |
```

## Lifted props

- `baseDisplayMessages` (`components/chat/timeline/useDisplayMessages.ts`, through `lib/runningSubagentRuns`, `lib/messageDisplayNormalization`, `lib/attachSyntheticContext`): the deduplicated, normalized messages with running subagent runs and synthetic context. Absent: `messages` as given. The admitted `applyRetryOverlay` still runs on top, as in React.
- `turnGrouping` (`components/chat/timeline/useTimelineRows.ts`, `lib/turns/*` grouping): each assistant message's `TurnGroupingContext`, by message id. Absent: the list groups `displayMessages` into turns itself, with React's own functions, so each reply gets its footer.
- `unreadReply` (`components/chat/lib/turns/unreadReply.ts`, `findUnreadReplyRow`): the unread reply's anchor. Absent: `unreadReplyStart()` returns `null`.
- `shouldAnimateUserMessage`, `onUserAnimationConsumed` (`components/chat/timeline/useUserSendAnimation.ts`): which sent prompt animates in. Absent: no prompt animates.
- `approvals` (`components/chat/timeline/useApprovalFooter.tsx` → `PendingWorkflowApprovals`): forwarded to the `pending-workflow-approvals` unit (its own lifted `readRuns`, `readLiveParts`). Absent: no runs, so no approval cards.
- `messageProps`: forwarded to every row's `chat-message` (its own lifted props: device, actions, selection). Absent: that unit's defaults.
- `selectionMenu` (`components/chat/engine/native/TranscriptSelectionMenu.tsx`): drawn over the list. Absent: no selection menu, as React draws none until text is selected.
- `native` (`MessageListNative`): the native calls in `native-calls.md`. Absent: React's behaviour when the DOM gives nothing (no row geometry).

## Choices the brief left open

- Rows are per display message through `chat-message`, not per turn part: the turn-part row model and `RowView` are unadmitted and not written. This changes less than a second row projection, and `chat-message` is what React's native-row parity tests compare against.
- `isInActiveTurn` and the approvals' `liveMessageIds` come from the messages after the last prompt while `sessionIsWorking`, the trailing turn `useTimelineRows` would report.
- `tableExpansion`, `revealGate` and `isLoadingOlder` are accepted and unused, as React's `MessageList` does not read them (`chat-viewport` passes the first two).
- `key` is accepted so `btw-panel`'s `key={ref.btwSessionId}` type-checks; NSH does not remount on it, and the unit already follows a changed `sessionKey`.

## Needs from importers

- `chat-viewport.tsx`: passes every React prop. To draw what React draws it should also pass `baseDisplayMessages`, `unreadReply`, `shouldAnimateUserMessage` and `onUserAnimationConsumed` once their modules are admitted or written, `approvals` (`readRuns`, `readLiveParts`), `messageProps` (device, actions, selection owner), `selectionMenu`, and `native`.
- `btw-panel.tsx`: the same list; it passes `transcript` as React's props only.

## Needs from other units

- `transcript-selection-menu` (not written): an NSH `TranscriptSelectionMenu` that takes the list's selected text range instead of a DOM scroller, to fill `selectionMenu`.
- `chat-message`: a `data-message-id` counterpart is its `testID`; nothing else missing.
