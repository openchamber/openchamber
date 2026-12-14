# session-goal-button registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionGoalButtonFixture } from "./fixtures/session-goal-button";
```

```tsx
  ["session-goal-button", SessionGoalButtonFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionGoalButtonFixture } from "./session-goal-button";
```

```ts
  ["session-goal-button", SessionGoalButtonFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/SessionGoalButton.tsx": {
      "module": "src/ui/session-goal-button.tsx",
      "exports": {
        "SessionGoalButton": "SessionGoalButton",
        "SessionGoalObjectiveCounter": "SessionGoalObjectiveCounter"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "target-fill",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_target_fill from "./target-fill.svg";
```

```ts
  "target-fill": icon_target_fill,
```

`src/ui/icons/target-fill.svg` (written by `node tools/icons.mjs`) is committed.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| SessionGoalButton, SessionGoalObjectiveCounter | `packages/ui/src/components/chat/SessionGoalButton.tsx` | `src/ui/session-goal-button.tsx` | The icon colour of `sessionGoalStatusColor` (a `var(--token)`) is the token's `text-` class. `aria-pressed` is the accessibility `selected` state. The button's `onMouseDown`/`onPointerDownCapture` `preventDefault` (keeping the editor's focus) and the `title` without a tooltip have no NSH counterpart. `React.memo` has no counterpart. Both components return fragments, as React; the fixtures wrap them. The module has no React tests of its own. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `goal` | `useSessionGoal(sessionId, directory).goal` (`hooks/useSessionGoal.ts`, not admitted: it reads the session); `enabled` is read from `useUIStore` | `null` |
| `goalCheckAvailable` | `useGoalCheckAvailable(directory, …)` (`hooks/useSessionGoal.ts`) | `true` |
| `armed`, `onArmedChange` (button); `armed` (counter) | `useSessionGoalArmStore` `armed` / `setArmed` (`stores/useSessionGoalArmStore.ts`, not admitted) | the button keeps its own armed state; the counter hides, as with the store's initial `false` |
| `vscodeRuntime` | `isVSCodeRuntime()` (`lib/desktop.ts`, not admitted) | `false` |

## Fixture

The arm store is global: both fixtures arm it (React through `useSessionGoalArmStore`, NSH through one shared signal), so the button shows the filled target in the info colour and the counters show. States: a session's button, with a tooltip, a draft's button, no button without a session or draft, counters under and over the limit, an empty counter, and right to left. A goal and a missing small model are NSH-only params for the behavior test (React reads them from the session and the routing store).

## Needs from other units

- `session-goal-dialog`: `SessionGoalDialog` with React's `open`, `onOpenChange`, `sessionId`, `directory`.
