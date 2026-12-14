## `packages/nsh/harness/Harness.tsx`

```tsx
import { DeviceFlowCodeFixture } from "./fixtures/device-flow-code";
  ["device-flow-code", DeviceFlowCodeFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { DeviceFlowCodeFixture } from "./device-flow-code";
  ["device-flow-code", DeviceFlowCodeFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/openchamber/DeviceFlowCode.tsx": {
      "module": "src/ui/device-flow-code.tsx",
      "exports": {
        "DeviceFlowCode": "DeviceFlowCode"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Device flow code | `sections/openchamber/DeviceFlowCode.tsx` | `src/ui/device-flow-code.tsx` | No component behavior omitted. Browser launch, cancellation and polling belong to the parent in React. |
```

## Lifted props

None. The browser and cancellation callbacks, device code, and translated caller text are already React props.

## Needs from other units

`settings-section` (W5) supplies `SettingsGroupTitle` at `src/ui/settings-section.tsx`. This unit uses its default level 3 heading.

## Fixture and interaction notes

- The reference fixture makes hidden dots transparent so the text dump records all 3 character positions on every clock phase. The React `BusyDots` still animates and its visible output is unchanged.
- The RTL case uses the Arabic account flow's caller text and an RTL frame. The unit's own strings follow the active fixture locale.
- Open and Cancel are named buttons, focused in order with Tab and activated with Enter or Space. They use the shared button's pointer styles and the keyboard-only focus overlay. The disabled Cancel is skipped by Tab; the headless test also tries to press it directly.
- The React module has no adjacent tests. The landed `BusyDots` tests cover the clock phase and fixed dot widths.
