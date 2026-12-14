# add-machine-dialog registration

### packages/nsh/harness/Harness.tsx

```tsx
import { AddMachineDialogFixture } from "./fixtures/add-machine-dialog";
  ["add-machine-dialog", AddMachineDialogFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { AddMachineDialogFixture } from "./add-machine-dialog";
  ["add-machine-dialog", AddMachineDialogFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/machines/AddMachineDialog.tsx": {
      "module": "src/ui/add-machine-dialog.tsx",
      "exports": {
        "AddMachineDialog": "AddMachineDialog"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Add machine dialog | `sections/machines/AddMachineDialog.tsx` | `src/ui/add-machine-dialog.tsx`: the method chips (pairing link, address and password, SSH), each method's fields in `SettingsStackedPanels`, SSH's port and command or install, the request sent once with the runtime captured, the failure text and diagnostic, closing blocked while adding | There is no `<form>`: the submit button builds the request from the active method's fields, and the browser's `required`, `type="url"` and `min`/`max` checks are a check that the active method's required field is filled and the port is a whole number from 1 to 65535 (nothing is sent otherwise). `maxLength` cuts the typed text; the port field keeps digits only. `type="password"` has no NSH counterpart in the shared `Input`; the description is hidden as React's `sr-only` |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `addMachine?: (request) => Promise<{ node, updated }>` | `addMachine` (`lib/locations/nodes-api.ts`) | Nothing is sent |
| `errorText?: (error) => { text, diagnostic? }` | `machineRequestErrorText(t, error, 'settings.machines.requestFailed')` (`components/sections/machines/machine-error.ts`) | The fallback text |

## Needs from other units

- settings-section: `SettingsChipGroup` (with `testID`), `SettingsStackedField` (`label` as a string, `controlClassName`, `info`), `SettingsCheckboxRow` (with `testID`).
- settings-stacked-panels: `SettingsStackedPanels({ active, panels })`.
- input: a secure (password) text entry.
