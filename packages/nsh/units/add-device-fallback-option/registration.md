# Add device fallback option registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { AddDeviceFallbackOptionFixture } from "./fixtures/add-device-fallback-option";

  ["add-device-fallback-option", AddDeviceFallbackOptionFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { AddDeviceFallbackOptionFixture } from "./add-device-fallback-option";

  ["add-device-fallback-option", AddDeviceFallbackOptionFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/remote-instances/AddDeviceFallbackOption.tsx": {
      "module": "src/ui/add-device-fallback-option.tsx",
      "exports": {
        "AddDeviceFallbackOption": "AddDeviceFallbackOption"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Add device fallback option | `sections/remote-instances/AddDeviceFallbackOption.tsx` | `src/ui/add-device-fallback-option.tsx`: the controlled fallback checkbox and its reserved LAN hint | Pressing the label toggles the checkbox without moving keyboard focus to it; the shared checkbox does not expose a focus ref. React has no test for this unit. |
```

## Lifted props

None. The component reads its labels through the NSH translation runtime.

## Needs from other units

`src/ui/checkbox.tsx` needs to forward a `ViewRef` to its focusable checkbox for label presses to move keyboard focus as they do in React. Label presses already toggle the value once.

The paired availability case (`case=add-device-fallback-option-change-availability`) supplies and withdraws the LAN URL while keeping the parent's checkbox state. The native tests assert that this transition produces no change callback, a checkbox activation reports exactly one new value, and Tab actually focuses the control before Space activation. There is no React test of this component.
