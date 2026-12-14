# Zone move menu items

## Lifted props

`isContextWindow?: boolean` supplies the result of `@/lib/contextWindow/role`'s `isContextWindow()`. It defaults to `false` for the main window. The shared `useUIStore` still supplies the current placement and moves the panel.

## Fixtures

Each state ID is also a fixture key. Capture the keys in `zone-move-menu-items.states.ts` separately so each window has one menu. Wait for `<state-id>-trigger` before capturing the German or Arabic fixture; the trigger mounts after its catalog loads. The detached key sets the React window role before the UI store caches it, so the React fixture import must come first in its registry.

Both fixtures use the production context menu. The focused trigger opens with Shift+F10; Escape dismisses without moving a panel. Destination rows expose their translated menu item names and disabled state, and selection sends the mode and logical destination to the store. The detached Center label still sends `bottom`.

## packages/nsh/harness/Harness.tsx

```tsx
import { zoneMoveMenuItemsFixtures } from "./fixtures/zone-move-menu-items";
  ...zoneMoveMenuItemsFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { zoneMoveMenuItemsFixtures } from "./zone-move-menu-items";
  ...zoneMoveMenuItemsFixtures,
```

## packages/nsh/ui-units.json

```json
    "components/layout/ZoneMoveMenuItems.tsx": {
      "module": "src/ui/zone-move-menu-items.tsx",
      "exports": {
        "ZoneMoveMenuItems": "ZoneMoveMenuItems"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "layout-bottom",
  "layout-center",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_layout_bottom from "./layout-bottom.svg";
import icon_layout_center from "./layout-center.svg";
  "layout-bottom": icon_layout_bottom,
  "layout-center": icon_layout_center,
```

## packages/nsh/DOCUMENTATION.md

```md
| Zone move menu items | `components/layout/ZoneMoveMenuItems.tsx` | `src/ui/zone-move-menu-items.tsx`, using the shared zone placement and move action | The native window supplies its role through `isContextWindow`; the React URL reader does not run in NSH. No colocated React test. |
```
