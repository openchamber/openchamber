## packages/nsh/harness/Harness.tsx

```tsx
import { NewPinListDialogFixture } from "./fixtures/new-pin-list-dialog";
  ["new-pin-list-dialog", NewPinListDialogFixture],
  ["new-pin-list-dialog-empty", NewPinListDialogFixture],
  ["new-pin-list-dialog-closed", NewPinListDialogFixture],
  ["new-pin-list-dialog-at-capacity", NewPinListDialogFixture],
  ["new-pin-list-dialog-narrow", NewPinListDialogFixture],
  ["new-pin-list-dialog-rtl", NewPinListDialogFixture],
  ["new-pin-list-dialog-sheet", NewPinListDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { NewPinListDialogFixture } from "./new-pin-list-dialog";
  ["new-pin-list-dialog", NewPinListDialogFixture],
  ["new-pin-list-dialog-empty", NewPinListDialogFixture],
  ["new-pin-list-dialog-closed", NewPinListDialogFixture],
  ["new-pin-list-dialog-at-capacity", NewPinListDialogFixture],
  ["new-pin-list-dialog-narrow", NewPinListDialogFixture],
  ["new-pin-list-dialog-rtl", NewPinListDialogFixture],
  ["new-pin-list-dialog-sheet", NewPinListDialogFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/sections/NewPinListDialog.tsx": {
      "module": "src/ui/new-pin-list-dialog.tsx",
      "exports": {
        "NewPinListDialog": "NewPinListDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| New pin list dialog | `session/sidebar/sections/NewPinListDialog.tsx` | `src/ui/new-pin-list-dialog.tsx`: names the list, creates its section through the host, closes, then pins to the returned list | The shared dialog names its close button in English; the shared input clamps changes to the limit after editing rather than rejecting excess at the caret. Enter calls the same submit handler without a DOM form. |
```

## Lifted props

- `pinListRequest`: `useSidebarSectionsUiStore(state => state.pinListRequest)` from `sectionActions.ts`. Omit it or pass `null` to keep the dialog closed. Supply a fresh request object to start with an empty name.
- `closePinListRequest`: the close action from `sectionActions.ts`. The caller clears its request.
- `createPinListWithSection`: the create action from `sectionActions.ts`. A null result closes the dialog without pinning. Omitting the action creates no list.
- `sheet`: the dialog presentation decision from `lib/device.ts`, `isMobile && !tabletLayout.enabled`. Defaults to the desktop dialog.

## Needs from other units

- `input`: forward `maxLength` to the native field so an edit at the limit can be rejected before it changes the caret. The dialog truncates an overlong append and discards other overlong edits to preserve the existing suffix. Also forward `submitBehavior` so the field can keep focus when Enter is declined on a blank name.
- `dialog`: translate the shared close button with `dialog.common.actions.close` and expose its test ID. Give it the keyboard-only hover fill. The port keeps the shared button and exercises it by label and keyboard.

## Fixture states

The base capture starts open with an empty name. Each alias selects one dialog at a time because the reference component has a single request store and takes modal focus. Use the viewport dimensions from `src/ui/new-pin-list-dialog.states.ts`; on React the narrow desktop footer breakpoint uses the actual viewport. The same IDs also work as native `state` params and React `state` query values. Populated and whitespace-only names are reached by typing in the real input on both sides. The Arabic fixture uses the real locale catalog and the same long input in both lanes. There is no loading or error screen; at capacity the create action refuses the request and the dialog closes without pinning.

There are no colocated React tests for `NewPinListDialog.tsx`. The behavior test covers dismissal by backdrop position; the shared manifest cannot address a point on the backdrop outside the centered popup.
