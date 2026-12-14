# packages/nsh/harness/Harness.tsx

```tsx
import { PlanConflictDialogFixture } from "./fixtures/plan-conflict-dialog";
import { planConflictDialogStates } from "../src/ui/plan-conflict-dialog.states";
  ["plan-conflict-dialog", PlanConflictDialogFixture],
  ...planConflictDialogStates.slice(1).map(({ id }) => [id, PlanConflictDialogFixture] as const),
```

# packages/nsh/reference/react/fixtures/index.ts

```ts
import { PlanConflictDialogFixture } from "./plan-conflict-dialog";
import { planConflictDialogStates } from "../../../src/ui/plan-conflict-dialog.states";
  ["plan-conflict-dialog", PlanConflictDialogFixture],
  ...planConflictDialogStates.slice(1).map(({ id }) => [id, PlanConflictDialogFixture] as const),
```

# packages/nsh/ui-units.json

```json
    "components/sections/account/storage/PlanConflictDialog.tsx": {
      "module": "src/ui/plan-conflict-dialog.tsx",
      "exports": {
        "PlanConflictDialog": "PlanConflictDialog"
      }
    },
```

# packages/nsh/DOCUMENTATION.md

```markdown
| Plan conflict dialog | `sections/account/storage/PlanConflictDialog.tsx` | `src/ui/plan-conflict-dialog.tsx`: load and resolve through the supplied backend, choose and revisit each changed part, and retain choices on save failure | The popup and plan previews use native scrollbars. |
```

## Lifted props

| Prop | React module | Default |
|---|---|---|
| `view` | `hooks/usePlanConflict.ts` | Loads from `backend.planConflict` when a target is open, with loading, ready and gone results. |
| `storageRequestError` | `lib/account/storage.ts` | Recognizes the backend's named `StorageRequestError` with a code other than `failed`. Supply the class to use the same instance check as React. |
| `sheet` | `lib/device.ts` via `components/ui/dialog.tsx` | Uses a sheet on a phone. A tablet host can override it. |
| `containerWidth` | CSS `@md` on the version row | Versions stack without a query container. With a measured container, they sit side by side starting at 448 points. |

## Needs from other units

- `dialog/dialog.tsx`: a scrollable popup and a translated label and test ID on the built-in close button. This unit supplies the scroll area and translated close control through the existing popup API.

## Fixture states

Each state is a separate registered fixture so a modal cannot cover another state's controls. `interactions.json` starts from those fixtures and drives the actual controls to selected, pending-save, error, success and dismissed states. Use a 390-point viewport for `plan-conflict-dialog-narrow` to compare the stacked footer as well as the narrow popup.

The native dialog ignores a response from a save that began before the dialog was dismissed or its target changed. It also refuses to save conflict data associated with a different plan. The reopen-during-save behavior assertion covers the dismissal race separately from the visual comparisons.
