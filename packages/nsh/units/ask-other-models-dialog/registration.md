# Ask other models dialog

## packages/nsh/harness/Harness.tsx

```tsx
import { AskOtherModelsDialogFixture } from "./fixtures/ask-other-models-dialog";
import { askOtherModelsDialogStates } from "../src/ui/ask-other-models-dialog.states";
  ...askOtherModelsDialogStates.map(({ id }) => [id, AskOtherModelsDialogFixture] as const),
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { askOtherModelsDialogFixtures } from "./ask-other-models-dialog";
  ...askOtherModelsDialogFixtures,
```

## packages/nsh/ui-units.json

```json
    "components/multirun/AskOtherModelsDialog.tsx": {
      "module": "src/ui/ask-other-models-dialog.tsx",
      "exports": {
        "AskOtherModelsDialog": "AskOtherModelsDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Ask other models dialog | `multirun/AskOtherModelsDialog.tsx` | `src/ui/ask-other-models-dialog.tsx` | History reads and multi-run launch stay with the host; the dialog receives the first prompt result and a launch action. No colocated React tests. |
```

## Lifted props

| Prop | Source and default |
|---|---|
| `firstPrompt` | `lib/multirun/laneData.ts#loadLaneFirstPrompt`, narrowed to the message ID. `undefined` means checking, `null` means no first prompt, and `{ error }` means unavailable. The caller scopes the result to the current open request and ignores stale reads. |
| `askOtherModels` | `lib/multirun/runActions.ts#askOtherModels`. Resolves to the run key and failed lane count. Rejections named `NotFirstTurnError` show the first-answer warning; other rejections show the generic failure. With no action supplied, an attempted launch shows the generic failure. |
| `modelPickerProviders` | Passes the model catalog selected by `selectProvidersForDirectory` in `stores/useConfigStore` through to `ModelMultiSelect`. When omitted the picker takes its normal default. |

`initialModels` and `isStarting` let a host seed a selection or show a launch it already owns. They default to an empty selection and no external pending launch.

## Needs from other units

`model-multi-select` supplies `ModelMultiSelect` and `ModelSelectionWithId`. The dialog passes the original selection callbacks, `spaceTarget`, and `dropdownSide="bottom"`. For the shared catalog and interaction fixtures it also passes `providers` and a picker `testID` prefix. Child IDs used by the fixtures are `<prefix>-add`, `<prefix>-search`, `<prefix>-option-0`, `<prefix>-chip-{index}`, `<prefix>-remove-{index}`, `<prefix>-variant-{index}`, and `<prefix>-variant-0-high`.

## Verification lanes

Each entry in `ask-other-models-dialog.states.ts` is a fixture alias in both registries. Mount one modal per viewport so the topmost focus trap and backdrop can be exercised. Capture the base alias in `units/ask-other-models-dialog/react.{light,dark}.layout.json`; use the state aliases for additional captures. Run `-narrow` at 390 × 800; the other aliases use 1280 × 800. The mock history supplies real pages to the React dialog, including the rejection and empty page. Selected states use the real picker to seed models; the pending launch pauses the second history request. The partial result returns the real metadata patch, then the empty prompt prevents each lane from starting.

The dialog opens without focusing a button. Tab visits the picker and its selected-row controls when eligible, then Cancel, Run when enabled, and Close. Enter or Space activates the focused button. The picker takes focus in its search field and consumes its own Escape; Escape outside it dismisses the dialog. The backdrop dismissal is tested with an offset press in the headless test because an ID-only press at its center hits the popup. The open dialog is named by its title and described by its eligibility status.
