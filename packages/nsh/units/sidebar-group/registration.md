# Sidebar group registration

### `packages/nsh/harness/Harness.tsx`

```tsx
import { SidebarGroupFixture } from "./fixtures/sidebar-group";

  ["sidebar-group", SidebarGroupFixture],
```

### `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SidebarGroupFixture } from "./sidebar-group";

  ["sidebar-group", SidebarGroupFixture],
```

### `packages/nsh/ui-units.json`

```json
    "components/sections/shared/SidebarGroup.tsx": {
      "module": "src/ui/sidebar-group.tsx",
      "exports": {
        "SidebarGroup": "SidebarGroup"
      }
    },
```

### `packages/nsh/DOCUMENTATION.md`

```md
| Sidebar group | `sections/shared/SidebarGroup.tsx` | `src/ui/sidebar-group.tsx`: a disclosure with a count and saved expansion by storage key and label | The HTML button type and DOM ID have no native counterpart; `accessibilityControls` links the trigger to the content by view ref. No colocated React tests. |
```

### Lifted props

None. The native storage mirror uses the same keys as React.

### Needs from other units

None. The existing icon and theme tokens cover this unit.
