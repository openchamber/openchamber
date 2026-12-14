### `packages/nsh/harness/Harness.tsx`

```tsx
import { SessionGoalDialogFixture } from "./fixtures/session-goal-dialog";
import { sessionGoalDialogStates } from "../src/ui/session-goal-dialog.states";
  ...sessionGoalDialogStates.map(({ id }) => [id, SessionGoalDialogFixture] as const),
```

### `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { SessionGoalDialogFixture } from "./session-goal-dialog";
import { sessionGoalDialogStates } from "../../../src/ui/session-goal-dialog.states";
  ...sessionGoalDialogStates.map(({ id }) => [id, SessionGoalDialogFixture] as const),
```

### `packages/nsh/ui-units.json`

```json
    "components/chat/SessionGoalDialog.tsx": {
      "module": "src/ui/session-goal-dialog.tsx",
      "exports": {
        "SessionGoalDialog": "SessionGoalDialog"
      }
    },
```

### `packages/nsh/DOCUMENTATION.md`

```md
| Session goal dialog | `packages/ui/src/components/chat/SessionGoalDialog.tsx` | `src/ui/session-goal-dialog.tsx`: create, edit and remove goals, live usage, file-backed and completed objectives, token budgets, and desktop dialog and phone sheet layouts | The host supplies goal data, checker availability, and save and remove actions. Native text supplies automatic paragraph direction; the textarea sets its four-row height via classes and enforces the limit on its controlled value. |
```

### Lifted props

| Prop | React source | Default |
| --- | --- | --- |
| `isMobile` | `stores/useUIStore.ts`, `lib/device.ts` | Desktop |
| `goal` | `hooks/useSessionGoal.ts` / `useSessionGoal` | No goal |
| `objectiveContent` | `hooks/useSessionGoal.ts` / `useGoalObjectiveContent` | No fetched content |
| `goalCheckAvailable` | `hooks/useSessionGoal.ts` / `useGoalCheckAvailable` | Allowed while checker availability is unknown |
| `setSessionGoal` | `lib/sessionGoalActions.ts` / `setSessionGoal` | Show the action-failed toast if the host supplies no writer |
| `clearSessionGoal` | `lib/sessionGoalActions.ts` / `clearSessionGoal` | Show the action-failed toast if the host supplies no writer |

### Needs from other units

- `Textarea` has no `maxLength` or `rows` prop. The dialog caps the controlled value and sets the computed four-row height through the field's classes. The native editor could briefly accept extra characters before the controlled value updates.
- `DialogContent` owns the desktop close button. It exposes no translated close label or close-button test ID.
- `ScrollableOverlay` has no `dir` prop. Its completed objective is one native paragraph that uses the text's direction.

### Fixture selection

Each state ID is registered as a fixture alias so only one modal owns keyboard focus at a time. Use the `width` from the state for the narrow and mobile captures. Pending and failed updates start with an editable goal and are reached by the interaction steps. In both fixtures, the fixture shortcuts advance live usage, replace the goal, and resolve a pending file read. The React fixture applies these to the real session store and HTTP response. The native test also verifies that a completed action on an earlier goal cannot close its replacement.
