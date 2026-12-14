## `packages/nsh/harness/Harness.tsx`

```tsx
import { MachineModelFieldsFixture } from "./fixtures/machine-model-fields";
  ["machine-model-fields", MachineModelFieldsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { MachineModelFieldsFixture } from "./machine-model-fields";
  ["machine-model-fields", MachineModelFieldsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/providers/MachineModelFields.tsx": {
      "module": "src/ui/machine-model-fields.tsx",
      "exports": {
        "MachineModelFields": "MachineModelFields"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| MachineModelFields | `packages/ui/src/components/sections/providers/MachineModelFields.tsx` | `packages/nsh/src/ui/machine-model-fields.tsx` | NSH draws Chromium's raw checkboxes and price steppers with native controls and theme tokens. Chromium's browser validation UI and held spinner repeat are not ported. No colocated React component tests. |
```

## `packages/nsh/theme/derived.json`

```json
    "machine-capability-bg": { "light": "#ffffff", "dark": "#3b3b3b" },
    "machine-capability-border": { "light": "#767676", "dark": "#858585" },
    "machine-capability-border-hover": { "light": "#4f4f4f", "dark": "#cecece" },
    "machine-capability-accent": { "light": "#0075ff", "dark": "#99c8ff" },
    "machine-capability-mark": { "light": "#ffffff", "dark": "#3b3b3b" },
```

## `packages/nsh/theme/themes/openchamber.theme.json`

The first five entries go in the light token map, and the next five go in the dark token map. The derived entries also supply the tokens when regenerating the other themes.

```json
      "machine-capability-bg": "#ffffffff",
      "machine-capability-border": "#767676ff",
      "machine-capability-border-hover": "#4f4f4fff",
      "machine-capability-accent": "#0075ffff",
      "machine-capability-mark": "#ffffffff",
      "machine-capability-bg": "#3b3b3bff",
      "machine-capability-border": "#858585ff",
      "machine-capability-border-hover": "#cececeff",
      "machine-capability-accent": "#99c8ffff",
      "machine-capability-mark": "#3b3b3bff",
```

## Lifted props

None. `Fields` is a type-only import, and `MODEL_CAPABILITIES` is already admitted.

## Needs from other units

`settings-section` supplies `SettingsCheckboxRow` and `SettingsStackedField`. For the verification lanes, `SettingsCheckboxRow` puts `testID` on its row button and `${testID}-checkbox` on its separately focusable checkbox. The rows have no disabled state in `MachineModelFields`. The inner settings checkboxes, price fields and variants field have no accessible name in React.

The landed `input` unit supplies `FIELD_SURFACE` and `FieldEdges`. The port uses those with the native input directly so price fields can have the spinbutton role and variants can use an uncontrolled initial value. The fixture loads French before mounting; only the RTL frame reverses the layout.
