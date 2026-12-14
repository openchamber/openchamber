## packages/nsh/harness/Harness.tsx

```ts
import { SessionDoneHintRowFixture } from "./fixtures/session-done-hint-row";
  ["session-done-hint-row", SessionDoneHintRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionDoneHintRowFixture } from "./session-done-hint-row";
  ["session-done-hint-row", SessionDoneHintRowFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/SessionDoneHintRow.tsx": {
      "module": "src/ui/session-done-hint-row.tsx",
      "exports": {
        "SessionDoneHintRow": "SessionDoneHintRow"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| SessionDoneHintRow | `packages/ui/src/components/chat/SessionDoneHintRow.tsx` | `src/ui/session-done-hint-row.tsx` | The host supplies the session record, live status and mark-done actions because the React sync context and actions are not shared. The native Button has no `onMouseDown` hook to suppress pointer focus. |
```

## Lifted props

- `session` and `status` stand for `useSession` and `useSessionStatus` from `@/sync/sync-context`. A missing session hides the row. A missing status is idle.
- `settleRunningOperatorChildren` stands for `@/sync/operator-children-done`. With no callback, the action proceeds without a child confirmation.
- `setSessionWorkState` stands for `@/sync/session-actions`. With no callback, pressing the action does nothing. A `null` result leaves tabs open because the host abandoned the write.
- `leaveFinishedSessions` stands for `@/lib/sessionTabs`. The host closes the tab after a successful write.

The optional `pending` prop also lets the host disable the button during an update it owns.

## Needs from other units

- The native `Button` has no pointer-down focus override. React prevents pointer-down focus from leaving the composer while still allowing keyboard focus on the button.
