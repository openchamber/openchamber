## packages/nsh/harness/Harness.tsx

```tsx
import { MachineStatusMarkFixture } from "./fixtures/machine-status";
  ["machine-status", MachineStatusMarkFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MachineStatusMarkFixture } from "./machine-status";
  ["machine-status", MachineStatusMarkFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/works/MachineStatus.tsx": {
      "module": "src/ui/machine-status.tsx",
      "exports": {
        "MachineStatusMark": "MachineStatusMark",
        "MachineStatusLines": "MachineStatusLines"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "alert",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_alert from "./alert.svg";
  "alert": icon_alert,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Machine status | `session/sidebar/works/MachineStatus.tsx` | `src/ui/machine-status.tsx`: the labeled warning or error icon and the matching status line | The caller supplies `mark` until NSH can read `lib/locations/nodes-store`; the unit has no controls or dedicated React tests |
```

## Lifted props

`mark?: { id; reach; state } | null` on both exports is the display slice of `useNodeMark(nodeId)` from `@/lib/locations/nodes-store`. A missing result shows neither the icon nor the line. The caller still passes `nodeId`, and a mark for another node is ignored.

`useMachineActionUnavailable` only provides three translation keys to the React unit. NSH calls `t()` with those same keys; it does not need the action hook or its result.
