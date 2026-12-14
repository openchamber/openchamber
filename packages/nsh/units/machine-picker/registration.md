# packages/nsh/harness/Harness.tsx

```tsx
import { MachinePickerEmptyFixture, MachinePickerFixture } from "./fixtures/machine-picker";
  ["machine-picker", MachinePickerFixture],
  ["machine-picker-empty", MachinePickerEmptyFixture],
```

# packages/nsh/reference/react/fixtures/index.ts

```ts
import { MachinePickerEmptyFixture, MachinePickerFixture } from "./machine-picker";
  ["machine-picker", MachinePickerFixture],
  ["machine-picker-empty", MachinePickerEmptyFixture],
```

# packages/nsh/ui-units.json

```json
    "components/machine-work/MachinePicker.tsx": {
      "module": "src/ui/machine-picker.tsx",
      "exports": {
        "MachinePicker": "MachinePicker"
      }
    },
```

# packages/nsh/DOCUMENTATION.md

```md
| Machine picker | `packages/ui/src/components/machine-work/MachinePicker.tsx` | `src/ui/machine-picker.tsx` | The host supplies the sorted machines because `useMachines` is not shared with NSH. The HTML button type has no native equivalent. |
```

## Lifted props

`machines?: readonly NodeMark[]` takes the sorted output of `@/hooks/useMachines`, which reads `@/lib/locations/nodes-store`. If omitted, the picker shows its empty message.

## Reference fixtures

Capture `machine-picker-empty` separately for the Ukrainian empty state. The React fixture reads a single global nodes store, so empty and populated pickers use separate fixture entries.

## Needs from other units

None. The server glyph is already registered.
