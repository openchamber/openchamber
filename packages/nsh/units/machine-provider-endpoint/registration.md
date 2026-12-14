## packages/nsh/harness/Harness.tsx

```tsx
import { MachineProviderEndpointFixture } from "./fixtures/machine-provider-endpoint";
  ["machine-provider-endpoint", MachineProviderEndpointFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MachineProviderEndpointFixture } from "./machine-provider-endpoint";
  ["machine-provider-endpoint", MachineProviderEndpointFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/providers/MachineProviderEndpoint.tsx": {
      "module": "src/ui/machine-provider-endpoint.tsx",
      "exports": {
        "MachineProviderEndpoint": "MachineProviderEndpoint"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| MachineProviderEndpoint | `sections/providers/MachineProviderEndpoint.tsx` | `src/ui/machine-provider-endpoint.tsx` | Native controls reproduce disclosure and submission without HTML `details` or `form`. Invalid values focus the field; Chromium's validation bubble is browser UI. The host supplies the endpoint-save result. |
```

## Lifted props

- `saveEndpoint` stands for the decoded write result of `@/lib/runtime-fetch`. The caller sends the request to `/api/provider/edit-connection/machine` using the active runtime, with `directory` as routing context and the provided abort signal. Return `{ ok: true }` for a successful response or `{ ok: false, code }` for a decoded error. A missing adapter or rejected request shows the existing save failure. The server still owns provider policy and writes.

## Needs from other units

- `settings-section` supplies `SettingsStackedField`. Its provider ID, URL and key labels appear above the corresponding native inputs.
- The landed `Input` wrapper lacks masking, URL keyboard and password autofill props. This unit uses the same field surface and edges with NSH's native input for those capabilities.

## Controls

| Control | Role and name | Pointer and keyboard |
|---|---|---|
| Disclosure | Button, translated Replace connection, with expanded state | Click, Space and Enter toggle it. Tab focuses it in order. Escape leaves it open. It retains its fields when reopened. |
| URL | Textbox, named from the translated Base URL label | Tab focuses it. Typing clears the key, copy ID and error. Enter submits, or focuses the invalid URL field. |
| Key | Masked textbox, named from the translated API key label | Tab focuses it and Enter submits subject to validation. |
| Copy ID | Textbox, named from the translated provider ID label | Tab focuses it after a conflict. Enter submits subject to validation. A blank required copy ID takes focus; the original ID disables the submit button. |
| Submit | Button, translated Replace connection or Save as a new provider | Click, Space and Enter submit once. Disabled controls do not submit or receive keyboard focus while saving. |

React's stacked labels are visible text without an accessible association. The native fields use those same translations for their accessible names. There are no colocated React tests for this component.
