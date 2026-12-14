# Machine work dialogs

## `packages/nsh/harness/Harness.tsx`

```tsx
import { machineWorkDialogsFixtures } from "./fixtures/machine-work-dialogs";
  ...machineWorkDialogsFixtures,
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { machineWorkDialogsFixtures } from "./machine-work-dialogs";
  ...machineWorkDialogsFixtures,
```

## `packages/nsh/ui-units.json`

```json
    "components/machine-work/MachineWorkDialogs.tsx": {
      "module": "src/ui/machine-work-dialogs.tsx",
      "exports": {
        "MachineWorkDialogs": "MachineWorkDialogs"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Machine work dialogs | `components/machine-work/MachineWorkDialogs.tsx` | `src/ui/machine-work-dialogs.tsx`: selects and keys the project or session dialog | `open` and `closeMachineWorkDialog` come from the host; the two child units own the forms and requests |
```

## Lifted props

- `open`: the request selected by `useMachineWorkDialogs(state => state.open)` in `components/machine-work/machineWorkDialogState.ts`. Omit it or pass `null` to mount neither dialog.
- `closeMachineWorkDialog`: the action from `components/machine-work/machineWorkDialogState.ts`. The host clears its request when the child asks to close. An omitted action leaves the request unchanged.
- `useProjectOnMachineDialogProps` and `moveSessionToMachineDialogProps`: pass through the corresponding child unit's lifted results and actions from the host. Their types come from the child exports. The wrapper supplies the request fields and `onClose`.

## Needs from other units

- `move-session-to-machine-dialog` and `use-project-on-machine-dialog` must supply their named exports and accept their React props. Their modal focus, controls, busy, error and result states belong to those ports.
- The project child's `next.kind === "move"` continuation replaces the host's `open` request with a move request. Supply the project child's lifted action through `useProjectOnMachineDialogProps`, wired to the same host that supplies `open`.
- `UseProjectOnMachineDialog.test.tsx` covers the project child's copy, existing checkout, keep and insecure-route submission modes. Those tests belong to `use-project-on-machine-dialog`. `MachineWorkDialogs.tsx` has no React test of its own.

## Fixture capture

Each state id is a fixture name because only one request can be open at a time. The native fixture also accepts the id as `state`. Capture `machine-work-dialogs-narrow` at 354 px so the dialog sees the same viewport as the frame. The React fixture clears the machine list and holds move-plan reads until their signal aborts; it renders the real dispatcher and dialogs. The legacy tagged layout JSON measures the frame and launchers. Use the full layout tree to compare the child dialogs by role, accessible name and text.
