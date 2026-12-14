# Movable pane

## packages/nsh/harness/Harness.tsx

```tsx
import { MovablePaneFixture } from "./fixtures/movable-pane";
  ["movable-pane", MovablePaneFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MovablePaneFixture } from "./movable-pane";
  ["movable-pane", MovablePaneFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/MovablePane.tsx": {
      "module": "src/ui/movable-pane.tsx",
      "exports": {
        "MovablePane": "MovablePane"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Movable pane | `layout/MovablePane.tsx` | `src/ui/movable-pane.tsx`: the same mounted pane follows its zone and waits when its destination is missing | Native Shell has no DOM portal or reparenting API. The layout owner supplies each zone body's bounds relative to a common positioned parent. The pane keeps its native parent, so moving between available zones needs no focus restoration. |
```

## Lifted props

`zoneHosts` replaces `components/layout/zoneHosts.ts`'s `useZoneHostsStore((state) => state.body[zone])`. The layout positions the pane under a common positioned parent and passes the physical bounds of each zone's content box in that parent's coordinates. Missing entries and `null` both leave the pane mounted but hidden.

## Needs from other units

None. The layout owner supplies `zoneHosts`.

The paired fixtures exercise both an absent host on initial mount and an absent destination during a move. The React fixture registers the actual `zoneHosts` store entry when the host arrives. The native tests map all three React tests to position, exact draft text, mount count and unmount assertions.
