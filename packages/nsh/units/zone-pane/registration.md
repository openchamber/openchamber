# ZonePane registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ZonePaneFixture } from "./fixtures/zone-pane";
  ["zone-pane", ZonePaneFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ZonePaneFixture } from "./zone-pane";
  ["zone-pane", ZonePaneFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/ZonePane.tsx": {
      "module": "src/ui/zone-pane.tsx",
      "exports": {
        "ZonePane": "ZonePane"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ZonePane | `packages/ui/src/components/layout/ZonePane.tsx` | `src/ui/zone-pane.tsx`: zone placement, docked, interactive and closing contexts, and clock pausing | DOM `inert` has no native subtree keyboard equivalent. The pane blocks the pointer and hides its accessibility subtree; nested native controls use `useZoneInert()` to leave the focus order while staying mounted. |
```

## Lifted props

None. `hooks/usePageColors.ts` and `components/layout/zoneInteractiveContext.ts` supply React context identities to this component. ZonePane provides those values itself. Native consumers read `DockedPanelSurfaceContext`, `ZoneInteractiveContext`, and `ZoneClosingContext` from `src/ui/zone-pane.tsx`.

## Needs from other units

- `movable-pane` owns zone placement and child retention. ZonePane uses its `MovablePane` export with `zone` and `children`. The fixture declares each pane inside its zone frame; if MovablePane requires a registered native host, connect each frame to that host through the unit's API when registering the fixtures.
- Guest-pane controls must use `useZoneInert()` when setting keyboard focusability and disabled state. NSH 0.9.0 exposes no view prop that removes every descendant from keyboard focus order in a mounted subtree.
