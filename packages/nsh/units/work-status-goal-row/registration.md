# work-status-goal-row registration

## packages/nsh/harness/Harness.tsx

```tsx
import { WorkStatusGoalRowFixture } from "./fixtures/work-status-goal-row";
```

```tsx
  ["work-status-goal-row", WorkStatusGoalRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkStatusGoalRowFixture } from "./work-status-goal-row";
```

```ts
  ["work-status-goal-row", WorkStatusGoalRowFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/work-status/WorkStatusGoalRow.tsx": {
      "module": "src/ui/work-status-goal-row.tsx",
      "exports": {
        "WorkStatusGoalRow": "WorkStatusGoalRow"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "target-fill",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; `target-fill.svg` is committed.

```ts
import icon_target_fill from "./target-fill.svg";
```

```ts
  "target-fill": icon_target_fill,
```

## packages/nsh/DOCUMENTATION.md

```md
| WorkStatusGoalRow | `components/chat/work-status/WorkStatusGoalRow.tsx` | `src/ui/work-status-goal-row.tsx`: the work status row of a session goal: the goal icon in its status color, the objective, pause (active) or resume (paused, blocked, budget limited) with an error toast when it fails, and the goal dialog it opens | The status colors of `sessionGoalStatusColor` (CSS variables) are the matching token classes (`text-status-info`, `text-surface-muted-foreground`, `text-status-warning`, `text-status-success`). The session goal and setting its status are lifted props (see registration.md). The React fixture seeds a sync child store with the goal sessions so `useSession` reads them |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `sessionGoal?: { goal, enabled }` (default no goal: nothing drawn) | `useSessionGoal(sessionId, directory)` (`hooks/useSessionGoal`: the session's goal metadata through `useSession`, and `useUIStore.sessionGoalEnabled`) |
| `onSetGoalStatus?: (sessionId, directory, status) => Promise<void>` | `setSessionGoalStatus` (`lib/sessionGoalActions`) |

## Needs from other units

- `work-status-primitives` (not written yet): `WorkStatusRow` (`leading`, `label`, `labelDir`, `onClick`, `ariaLabel`, `value`, `testID`) and `WorkStatusRowAction` (`tone`, `disabled`, `ariaLabel`, `onClick`, children, `testID`).
- `session-goal-dialog` (not written yet): `SessionGoalDialog` with `open`, `onOpenChange`, `sessionId`, `directory`.
