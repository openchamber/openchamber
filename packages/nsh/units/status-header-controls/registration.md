# status-header-controls registration

Taken from candidate `d6dbc07b34c6a162497757b065ed497ae169b06c`: the unit, its states, both fixtures, the behaviour and snapshot tests and the frozen React references under `units/status-header-controls/`, unchanged. Added here: `interactions.json` (hover, press, focus, Enter, the scope menu opened, moved with the keys, dismissed with Escape and chosen) for every layout, and this file.

## packages/nsh/harness/Harness.tsx

```tsx
import { StatusHeaderControlsFixture } from "./fixtures/status-header-controls";
```

```tsx
  ["status-header-controls", StatusHeaderControlsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { StatusHeaderControlsFixture } from "./status-header-controls";
```

```ts
  ["status-header-controls", StatusHeaderControlsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/work-status/StatusHeaderControls.tsx": {
      "module": "src/ui/status-header-controls.tsx",
      "exports": {
        "StatusHeaderControls": "StatusHeaderControls"
      }
    },
```

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| StatusHeaderControls (`components/chat/work-status/StatusHeaderControls.tsx`) | `src/ui/status-header-controls.tsx` | `WorkStatusTouchContext` is the `touch` prop. Select controls open the `dropdown-menu` unit's radio menu; buttons activate on press, Enter and Space; a touch hold shows the control's name as a tooltip (`longPressTooltip`) and the press that ends it does not activate. |
```

## Lifted props

- `touch: boolean` — `WorkStatusTouchContext` (`components/chat/work-status/touchContext.ts`, a React context, not admitted).

## Needs from other units

- None.
