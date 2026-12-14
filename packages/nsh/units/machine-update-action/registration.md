## `packages/nsh/harness/Harness.tsx`

```tsx
import { MachineUpdateStatusFixture } from "./fixtures/machine-update-action";
  ["machine-update-action", MachineUpdateStatusFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MachineUpdateStatusFixture } from "./machine-update-action";
  ["machine-update-action", MachineUpdateStatusFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/machines/MachineUpdateAction.tsx": {
      "module": "src/ui/machine-update-action.tsx",
      "exports": {
        "MachineUpdateStatus": "MachineUpdateStatus",
        "MachineUpdateAction": "MachineUpdateAction",
        "MachineUpdateCall": "MachineUpdateCall",
        "MachineUpdateConfirmDialog": "MachineUpdateConfirmDialog"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "download",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_download from "./download.svg";
  "download": icon_download,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Machine update action | `components/sections/machines/MachineUpdateAction.tsx` | `src/ui/machine-update-action.tsx`: actions, progress, linked-machine lookup and busy-session confirmation | The host supplies machine data, update checks and requests, and pending confirmation. Status uses a polite live region because NSH has no `status` role. The shared dialog's close label is currently English. |
```

## Lifted props

| Prop | React module | Host contract |
|---|---|---|
| `updateState` | `hooks/useMachineUpdate.ts` | Supply `support`, `check` and `run` for the displayed machine. The host owns refresh and polling. Without a snapshot no status or action is shown. |
| `requestUpdate` | `hooks/useMachineUpdate.ts` | Handle an update request and use the supplied `onMachineChange` when there is a changed machine. The host owns the busy-session decision, update requests, outcome notifications and runtime changes. Without the callback the press has no external effect. |
| `machines` | `hooks/useMachineList.ts` | Supply the current list. Until it has a linked machine with the requested ID, `MachineUpdateCall` draws nothing. |
| `pending`, `onClose` | `lib/locations/machine-update.ts` | The host supplies the current confirmation and clears it on `onClose`. The dialog is closed when there is no pending confirmation. |

## Needs from other units

The dialog owns its close button and does not accept a localized close label. It should resolve `dialog.common.actions.close` like its React counterpart. The shared button lacks `autoFocus`; the dialog instead focuses its first control, Cancel.

## Fixture details

The default fixture keeps the confirmation closed. The one-session and several-session dialog states can be loaded with the `state` parameter or reached through the icon and named buttons. The reference fixture waits for all three real progress dots to appear before pausing its clock for capture. NSH's text dump includes the full inline run even when a dot is transparent.
