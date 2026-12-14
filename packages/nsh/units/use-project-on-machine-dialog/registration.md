# use-project-on-machine-dialog registration

### packages/nsh/harness/Harness.tsx

```tsx
import { UseProjectOnMachineDialogFixture } from "./fixtures/use-project-on-machine-dialog";
```

```tsx
  ["use-project-on-machine-dialog", UseProjectOnMachineDialogFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { UseProjectOnMachineDialogFixture } from "./use-project-on-machine-dialog";
```

```ts
  ["use-project-on-machine-dialog", UseProjectOnMachineDialogFixture],
```

### packages/nsh/ui-units.json

```json
    "components/machine-work/UseProjectOnMachineDialog.tsx": {
      "module": "src/ui/use-project-on-machine-dialog.tsx",
      "exports": {
        "UseProjectOnMachineDialog": "UseProjectOnMachineDialog"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Use project on machine dialog | `machine-work/UseProjectOnMachineDialog.tsx` | `src/ui/use-project-on-machine-dialog.tsx`: the machine picker, then the machine's match: keep the project there (switch), where (each checkout, a fresh clone, or the clone hint), the files to carry with their sizes (suggested ones picked for a clone; none while the route is insecure, the machine key changed or the policy blocks files), submit, the kept project's progress, the ready line with the files it kept, open there (or move the session), the failure or sending status, back and close | A modal shows one state at a time, so the fixture draws the state `host.params.state` names (`?state=` on the React page), the copy state by default; the behavior test opens each. The hooks' state (`useSendProjectChoices`, `useKeptProjectProgress`) is the dialog's own here, over the lifted requests; `MachineRequestError`'s `code` is read structurally. `nodeDirectoryKey` is written in place (`/nodes/<id><path>`); `location.ts` is not shared |
```

## Lifted props

- `machines?: NodeMark[]`: `useMachines()` (`hooks/useMachines.ts`, the nodes store).
- `filesAllowed?: boolean`: `useEnterprisePolicyStore((state) => state.remoteMachineFiles)` (not shared). Absent, `false`, the store's value before the policy is known.
- `matchProjectOnMachine?` and `readCarryCandidates?`: the requests `useSendProjectChoices` makes (`lib/locations/machine-work-api.ts`). Absent, the dialog never loads a machine.
- `sendProjectToMachine?`: `lib/locations/machine-work-api.ts`. `bindSatelliteProject?`: `lib/locations/nodes-api.ts`.
- `satelliteProjects?: (machineId) => SatelliteProject[] | undefined` and `satelliteError?`: `useMachineList(preparing)` inside `useKeptProjectProgress` (the caller polls while a kept project prepares).
- `machineRequestErrorText?: (error) => string`: `machineRequestErrorText(t, error, 'machineWork.failed').text` (`components/sections/machines/machine-error.ts`). Absent, `machineWork.failed`.
- `openMachineWorkDialog?: (dialog) => void`: `components/machine-work/machineWorkDialogState.ts`, for the move-session next step.

## Needs from other units

- `machine-picker` (`./machine-picker`): `MachinePicker` with `onPick(machine | null)`.
- `dialog` (landed): `DialogTitle` takes a string child only; fine here.
- The verification batch: this unit's fixture draws one state per read, chosen by the `state` param; `units/use-project-on-machine-dialog/interactions.json` starts from the default state.
