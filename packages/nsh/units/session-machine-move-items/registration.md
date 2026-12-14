# Session machine move items

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionMachineMoveItemsFixture } from "./fixtures/session-machine-move-items";
  ["session-machine-move-items", SessionMachineMoveItemsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { SessionMachineMoveItemsFixture } from "./session-machine-move-items";
  ["session-machine-move-items", SessionMachineMoveItemsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/SessionMachineMoveItems.tsx": {
      "module": "src/ui/session-machine-move-items.tsx",
      "exports": {
        "SessionMachineMoveItems": "SessionMachineMoveItems"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Session machine move items | `packages/ui/src/components/session/sidebar/sessions/SessionMachineMoveItems.tsx` | `src/ui/session-machine-move-items.tsx`: machine destinations and the exact move or checkout request | The caller supplies the ordered machine list, checkout membership and dialog action. NSH's shared menu skips disabled rows during keyboard navigation; Base UI lets the keyboard highlight them without activating them. |
```

## Lifted props

| Prop | React owner | If omitted |
|---|---|---|
| `machines` | `@/hooks/useMachines`: the machines in display order, with their ids, names and reachability | No paired machines |
| `holding` | `nodeProjectsOn` in `@/lib/locations/nodes-store`: the set of machine ids that hold the requested project | No machine is known to hold the project |
| `openMachineWorkDialog` | `@/components/machine-work/machineWorkDialogState`: the action that receives the dialog request | The item makes no dialog request |

The `Item` slot accepts the native dropdown or context-menu item. Its `onSelect` is the native equivalent of the React slot's `onClick`. The shared `server` icon is already registered.

The fixture clears the React node store to reach the header-only and remote-to-local cases. The Arabic replay changes the locale through the i18n provider. There are no React tests of this module. The port tests assert the exact three dialog payloads, including direct transfer between two remote machines and the disabled guard.

## Needs from other units

The shared menu owns focus and keyboard navigation. NSH needs the option to focus a disabled item through keyboard navigation without making it pressable or hoverable, as Base UI does.
