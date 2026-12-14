# machine-provider-labels registration

### packages/nsh/harness/Harness.tsx

```tsx
import { MachineProviderLabelsFixture } from "./fixtures/machine-provider-labels";
  ["machine-provider-labels", MachineProviderLabelsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { MachineProviderLabelsFixture } from "./machine-provider-labels";
  ["machine-provider-labels", MachineProviderLabelsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/providers/MachineProviderLabels.tsx": {
      "module": "src/ui/machine-provider-labels.tsx",
      "exports": {
        "MachineProviderLabels": "MachineProviderLabels"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Machine provider labels | `sections/providers/MachineProviderLabels.tsx` | `src/ui/machine-provider-labels.tsx` (schemas in `machine-provider-labels.fields.ts`): edit a machine provider's labels: the endpoint form when supported, where it is configured, the name, a connection header pair, each model's name, context window and output limit, remove/undo (never the last enabled model), its model fields, added models, the load or save failure, Save (only the changed names, limits and fields, the header through edit-connection) and Cancel; the requests end when the form goes | `required` is checked before Save sends (no browser form validation); the limits are text fields read as numbers and the header value is not masked (the landed `Input` has no number or secure mode); the fieldset's `disabled` is a non-interactive dimmed view; `machine-model-fields.ts` is not admitted, so its schema and `changedModelFields` are in `.fields.ts` |
```

## Lifted props

- `runtimeFetch?: (path, { directory, signal, method, headers, body, cache }) => Promise<Response>` stands for `runtimeFetch` (`lib/runtime-fetch.ts`, which adds the runtime's base URL, auth and the remote directory). Absent: the global `fetch` with the path as given.

## Needs from other units

- `settings-section` (W5): `SettingsSection` (`title`, children) and `SettingsStackedField` (`label`, children).
- `machine-model-fields` (`MachineModelFields`, `value`, `onChange`) and `machine-provider-endpoint` (`MachineProviderEndpoint`, `directory`, `providerId`, `version`, `onSaved`).
- `input`: a number keyboard and a secure (password) mode.
- Shared modules: admit `components/sections/providers/machine-model-fields.ts` (it imports only zod).

## Fix pass

The fixtures show four forms, each for its own provider id, and both answer the labels read per provider (React through a `fetch` stub keyed by the id in the path, NSH through `runtimeFetch`): the base provider, a read-only one (`writable: false`, no header support, no removable model, no config path), one whose read fails (the load-failure alert, Save disabled) and a right-to-left one without limits. React's inputs and buttons are tagged in order from the same response, so both sides name them alike.
