# global-question-dialogs registration

## packages/nsh/harness/Harness.tsx

```tsx
import { GlobalQuestionDialogsFixture } from "./fixtures/global-question-dialogs";
  ["global-question-dialogs", GlobalQuestionDialogsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { GlobalQuestionDialogsFixture } from "./global-question-dialogs";
  ["global-question-dialogs", GlobalQuestionDialogsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/GlobalQuestionDialogs.tsx": {
      "module": "src/ui/global-question-dialogs.tsx",
      "exports": {
        "GlobalQuestionDialogs": "GlobalQuestionDialogs"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| GlobalQuestionDialogs | `components/layout/GlobalQuestionDialogs.tsx` → `src/ui/global-question-dialogs.tsx` | Mounts the four global dialog units in React's order. Their request states, controls and keyboard behavior belong to the individual units. The composition has no layout of its own. |
```

## Lifted props

None.

## Needs from other units

The composition renders `SharedTrustConfirmDialog`, `OperatorChildrenDoneDialog`, `MachineWorkDialogs` and `MachineUpdateConfirmDialog` with their default props. Their own fixtures supply pending requests and exercise the dialogs.
