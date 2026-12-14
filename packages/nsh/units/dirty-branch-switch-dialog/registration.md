## `packages/nsh/harness/Harness.tsx`

```tsx
import { DirtyBranchSwitchDialogFixture } from "./fixtures/dirty-branch-switch-dialog";
  ["dirty-branch-switch-dialog", DirtyBranchSwitchDialogFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { DirtyBranchSwitchDialogFixture } from "./dirty-branch-switch-dialog";
  ["dirty-branch-switch-dialog", DirtyBranchSwitchDialogFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/DirtyBranchSwitchDialog.tsx": {
      "module": "src/ui/dirty-branch-switch-dialog.tsx",
      "exports": {
        "DirtyBranchSwitchDialog": "DirtyBranchSwitchDialog"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "alert",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_alert from "./alert.svg";
  "alert": icon_alert,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| DirtyBranchSwitchDialog | `packages/ui/src/components/views/git/DirtyBranchSwitchDialog.tsx` | `src/ui/dirty-branch-switch-dialog.tsx`: native dialog and commit field, explicit and automatic message generation, optional push, revert and error toasts | The native close button carries the translated accessibility label directly; React draws the same name through a screen-reader-only span. There is no adjacent React component test. |
```

## Lifted props

None.

## Needs from other units

- `action-toolbar`: the landed unit has no `ButtonTooltip` export. Its underlying `Tooltip` supplies the same hint and anchor here.
- `dialog`: its built-in close control exposes neither a translated label prop nor a test ID. This unit uses the dialog without that control and renders the translated close button in the same position.

## Fixture states

The fixture opens one modal at a time to keep focus and dismissal local to that modal. Select a state from `dirty-branch-switch-dialog.states.ts` with the React `state` query or URL hash and the NSH `state` host parameter. Use the state's viewport dimensions for both lanes; the narrow state uses 390 × 800.

The interaction captures use the dialog's real controls to reveal its tooltip, show the push mark, update the draft, hold each action pending, emit an error toast, and dismiss the dialog. The deferred fixture holds its callback promises so the disabled state stays visible throughout capture.
