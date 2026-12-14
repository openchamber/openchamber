# Space apply dialog

## `packages/nsh/harness/Harness.tsx`

```tsx
import { spaceApplyDialogFixtures } from "./fixtures/space-apply-dialog";
  ...spaceApplyDialogFixtures,
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { spaceApplyDialogFixtures } from "./space-apply-dialog";
  ...spaceApplyDialogFixtures,
```

## `packages/nsh/ui-units.json`

```json
    "components/session/spaces/SpaceApplyDialog.tsx": {
      "module": "src/ui/space-apply-dialog.tsx",
      "exports": {
        "SpaceApplyDialog": "SpaceApplyDialog"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Space apply dialog | `session/spaces/SpaceApplyDialog.tsx` | `src/ui/space-apply-dialog.tsx`: branch and changes choices, preview, refusals, start and retry, desktop dialog and phone sheet | The host supplies space state, classified results and actions. The desktop close label and focus/scroll behavior are limited by the shared native controls. |
```

## Lifted props

| Prop or result field | React owner | Contract |
|---|---|---|
| `spaceId`, `name`, `gatekeeperGone`, `onClose` | `lib/spaces/spaces-store` | The selected `applyDialog` ID, the journey's displayed name, whether its damage is `gatekeeper_gone`, and the close action. No ID means no dialog. |
| `agentWorking`, `branchNameOfSpace` | `lib/spaces/space-apply` | Live activity and the computed default branch. Deletion defaults off while the agent is working at open. The default branch is `space` when no result is available. |
| `previewRead`, `reloadPreview` | `lib/spaces/spaces-api` and `lib/spaces/space-apply` | The host starts the preview when the selected ID opens, supplies its loading, preview or classified refusal, and aborts the previous read on close, reload or ID change. Start success requests another read. An absent result shows loading. |
| `applySpace`, `ClassifiedApplyRefusal.changesClosed` | `lib/spaces/space-apply` | Run the exact request passed by the dialog and return the result of `applySpace`, with the required `closesChanges` result on an apply refusal. The host retains runtime-generation checks, transfer, removal and archive bookkeeping. |
| `startSpace` | `lib/spaces/space-repair` and `lib/spaces/spaces-store` | Run the start action and return whether it started or the displayed failure from the store. |
| `ApplyRefusal.failureText`, failed `startSpace.failureText` | `session/spaces/spaceFailureText.ts` | The caller supplies the localized result of `spaceFailureText` for generic and start failures. Specific refusals use their original translation keys in the unit. |

`isMobile` can override the admitted UI store in a fixture. `defaultAs` and `initialAction` seed an already reached state. They default to the new-branch choice with no action underway.

## Needs from other units

- `DialogContent` needs a localized close-label prop and a close-button test ID. Its button says "Close" in other languages. It also needs the React dialog's fallback focus on the popup and a scrolling popup at the desktop height cap. The branch input can take focus when present on open.
- `Input` keeps the test ID on its field frame. Its native editable child supplies the accessible name and uses `app.type` through the frame selector. The current editable child does not publish a textbox role in headless accessibility.
- `ScrollableOverlay` renders a native scroller in place of React's `as="ul"`. The wrapper keeps the list role and 96 px height cap. Individual paths remain separately tagged text rows; NSH has no `listitem` role.

## Fixture and keyboard

The fixture opens one modal at a time so it has the real focus and viewport. The base alias is `space-apply-dialog`; each state ID is also a fixture alias. Use each state's width and height for its overlay. Both fixtures use the same state IDs and mount the real dialog. React's fixtures seed the space and activity stores and answer the preview, start and apply requests in memory. Already-reached action states use the real controls to enter those states.

The branch field accepts native editing; Enter in the field does not submit. Tab traverses the enabled field, radios, checkbox, footer buttons and Close in tab order. Space and Enter select a focused radio; arrows leave the independent radio choices unchanged. Space toggles the checkbox, and Enter leaves it alone. Cancel, Close, backdrop and Escape dismiss the same modal unless applying. While an apply is pending, Cancel and Apply are disabled. While starting, Start is disabled and no second start is sent. The React source has no adjacent tests.
