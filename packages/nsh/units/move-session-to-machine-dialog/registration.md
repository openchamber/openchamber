# Move session to a machine

## Lifted props

| Prop | React owner | When omitted |
|---|---|---|
| `machineName` | `@/lib/locations/nodes-store` (`useNodeMark().name`) | Non-local machine is unnamed; local uses `settings.machines.thisComputer`. |
| `planSessionMove` | `@/hooks/useSessionMovePlan` and `@/lib/locations/machine-work-api` | No request is sent; the dialog shows its loading state. With a loader, its signal is aborted on a new target or disposal. Checkout and push still default to the first checkout and off, respectively. |
| `moveSessionToMachine` | `@/lib/locations/machine-work-api` | Move is disabled; no request is sent. |
| `setCurrentSession` | `@/sync/session-ui-store` | Success still closes the dialog; no session navigation is requested. |
| `sheet` | `@/lib/device`, via `DialogContent` | The desktop dialog is centered. The caller can select the phone sheet. |

The request adapters return a success value or a typed error. `@/lib/locations/nodes-api` and `@/components/sections/machines/machine-error` belong at that adapter boundary. Provide the error code and translated message key, or the server message for an unrecognized machine error. The unit translates `insecure_route` with the move-specific key and uses `machineWork.failed` for an unclassified error. The runtime generation check uses `src/state/runtime-switch.ts`.

## Needs from other units

`src/ui/dialog/dialog.tsx`: `DialogDescription` has no `dir` prop. Native paragraphs infer their writing direction, but the wrapper keeps the dialog's alignment. The shared icon-only close button only exposes the English `Close` label and has no test ID. The popup has no whole-dialog vertical scroller for short windows; the new-files list has its own scroller.

No React test file belongs to `MoveSessionToMachineDialog.tsx`. The sibling project-send tests exercise a different dialog.

The base fixture uses the reference default viewport. The state file gives sizes for the narrow desktop dialog and phone sheet. Both fixture registries accept every state ID. Both fixtures cover recognized plan errors, a rejection with no loaded machine name, and new files that do not require a push. The React fixture intercepts this session's move endpoint and configures the real node and session-navigation stores.

## packages/nsh/harness/Harness.tsx

```tsx
import { MoveSessionToMachineDialogFixture, moveSessionToMachineDialogVariants } from "./fixtures/move-session-to-machine-dialog";
  ["move-session-to-machine-dialog", MoveSessionToMachineDialogFixture],
  ...moveSessionToMachineDialogVariants.map((id): [string, typeof MoveSessionToMachineDialogFixture] => [id, MoveSessionToMachineDialogFixture]),
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { MoveSessionToMachineDialogFixture, moveSessionToMachineDialogVariants } from "./move-session-to-machine-dialog";
  ["move-session-to-machine-dialog", MoveSessionToMachineDialogFixture],
  ...moveSessionToMachineDialogVariants.map((id): [string, typeof MoveSessionToMachineDialogFixture] => [id, MoveSessionToMachineDialogFixture]),
```

## packages/nsh/ui-units.json

```json
    "components/machine-work/MoveSessionToMachineDialog.tsx": {
      "module": "src/ui/move-session-to-machine-dialog.tsx",
      "exports": {
        "MoveSessionToMachineDialog": "MoveSessionToMachineDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Move session to a machine | `components/machine-work/MoveSessionToMachineDialog.tsx` | `src/ui/move-session-to-machine-dialog.tsx`: plan, checkout and push choices, move progress, errors and retry | The host supplies the machine name, plan and move requests, typed error presentation, and session navigation. Native status announcements use a polite live region. The shared dialog owns the icon-only close button and description. |
```
