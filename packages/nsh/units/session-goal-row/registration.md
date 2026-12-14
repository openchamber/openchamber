# SessionGoalRow registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionGoalRowFixture } from "./fixtures/session-goal-row";
  ["session-goal-row", SessionGoalRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionGoalRowFixture } from "./session-goal-row";
  ["session-goal-row", SessionGoalRowFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/SessionGoalRow.tsx": {
      "module": "src/ui/session-goal-row.tsx",
      "exports": {
        "SessionGoalRow": "SessionGoalRow"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "pause",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_pause from "./pause.svg";
  "pause": icon_pause,
```

## packages/nsh/DOCUMENTATION.md

```md
| SessionGoalRow | `packages/ui/src/components/chat/SessionGoalRow.tsx` | `src/ui/session-goal-row.tsx` | The host supplies goal data and mutations. NSH uses a measured breakpoint and shrinkable text for paused usage. Browser mouse-down focus suppression and native title tooltips have no direct equivalents on the shared Button and Tooltip. The 3 React subagent tests carry over at the row's lifted live-state boundary. |
```

## Lifted props

| Prop | React source and default |
|---|---|
| `goal`, `enabled` | `@/hooks/useSessionGoal` (`useSessionGoal`). With no goal, the row is absent. `enabled` defaults to `true`, matching the UI preference's initial value. |
| `objectiveContent` | `@/hooks/useSessionGoal` (`useGoalObjectiveContent`). File-backed goals use the supplied full objective or the translated placeholder while the file is unavailable. Inline goals use `goal.objective`. |
| `sessionStatus` | `@/sync/sync-context` (`useSessionStatus`). An absent status counts as idle for evaluation. |
| `waitingForSubagents` | `@/sync/global-session-status` (`useGlobalSessionStatusStore`, `hasActiveSubagent`). Defaults to `false`. The host supplies the descendant check for the current session. |
| `setSessionGoalStatus` | `@/lib/sessionGoalActions`. The host performs the async status write for the supplied session and directory. Without a host handler, a press leaves the status unchanged. Rejection shows the same translated error through the ported toast. |

`busy` also accepts an optional host write in flight. Its default leaves the row's own pending state in control. The React fixture enters the busy state by pressing the real button against a pending metadata response. The absent-row fixture covers missing session and goal. The NSH behavior test separately exercises the disabled preference, which is global in React.

## Needs from other units

- `button`: prevent pointer presses from taking focus away from the editor while keeping Tab, Enter and Space.
- `tooltip`: support Escape dismissal and give the nested button a keyboard tooltip anchor across platforms. The landed tooltip supplies hover and touch long press.
