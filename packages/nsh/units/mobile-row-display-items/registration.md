## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileRowDisplayItemsFixture, mobileRowDisplayItemsFixtures } from "./fixtures/mobile-row-display-items";
  ["mobile-row-display-items", MobileRowDisplayItemsFixture],
  ...mobileRowDisplayItemsFixtures,
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MobileRowDisplayItemsFixture, mobileRowDisplayItemsFixtures } from "./mobile-row-display-items";
  ["mobile-row-display-items", MobileRowDisplayItemsFixture],
  ...mobileRowDisplayItemsFixtures,
```

## `packages/nsh/ui-units.json`

```json
    "apps/mobileSidebar/MobileRowDisplayItems.tsx": {
      "module": "src/ui/mobile-row-display-items.tsx",
      "exports": {
        "MobileRowDisplayItems": "MobileRowDisplayItems"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Mobile row display items | `packages/ui/src/apps/mobileSidebar/MobileRowDisplayItems.tsx` | `src/ui/mobile-row-display-items.tsx` | The session display store and the pinned-in-work write are supplied by the caller because those modules are not admitted to NSH. |
```

## Lifted props

- `pinnedInWork`, `detailedZoneRows`, `setDetailedZoneRows`, `worktreeNameByBranch`, `setWorktreeNameByBranch`, `showSubagentSessions`, and `setShowSubagentSessions` stand for `@/stores/useSessionDisplayStore`. The menu uses the mobile defaults when values are absent.
- `setPinnedInWork` stands for `@/lib/pinnedInWork`. The caller owns the persisted write and its rollback. Without a setter, selecting the row dismisses the menu and leaves the setting unchanged.
- `saveDisplayPreferences` accepts the same sparse settings patches as `updateDesktopSettings`. The default saves through the native window's registered Settings API, since the browser persistence function returns failure before writing when there is no `window`.

## Fixture states

The base fixture uses the mobile defaults. Each state ID is also a fixture alias, so each React capture can initialize the real stores for that state. `interactions.json` uses those aliases as its starting states. The French fixture uses the existing longer labels in a 180 px menu. The Arabic fixture changes both the language and layout direction.

The base layout compares against the base capture. The checked, unchecked, narrow, RTL, hidden and disabled states each have a separate interaction capture, so a narrow or translated fixture is not compared to the base geometry. The behavior tests assert the saved field and value for each ordinary setting and the separate pinned-in-work callback.
