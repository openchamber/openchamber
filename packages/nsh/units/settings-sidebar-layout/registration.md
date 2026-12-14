# Settings sidebar layout

## Lifted props

`isVSCode?: boolean` takes the result of `isVSCodeRuntime()` from `@/lib/desktop`. It defaults to `false` in Native Shell. `className` keeps the React prop name; Native Shell's class resolver applies the caller's classes after the base classes.

## Needs from other units

`ScrollableOverlay` reserves the gutter on the physical right but positions the thumb at the logical end. In RTL the thumb therefore appears on the left. React keeps both on the right. The port uses the existing scroller unchanged.

## packages/nsh/harness/Harness.tsx

```tsx
import { SettingsSidebarLayoutFixture } from "./fixtures/settings-sidebar-layout";
  ["settings-sidebar-layout", SettingsSidebarLayoutFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SettingsSidebarLayoutFixture } from "./settings-sidebar-layout";
  ["settings-sidebar-layout", SettingsSidebarLayoutFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/shared/SettingsSidebarLayout.tsx": {
      "module": "src/ui/settings-sidebar-layout.tsx",
      "exports": {
        "SettingsSidebarLayout": "SettingsSidebarLayout"
      }
    },
    "src/ui/settings-sidebar-layout.tsx#SettingsSidebarLayout": {
      "className": {
        "to": "className",
        "classes": true
      }
    },
```

The first entry goes in `units`, the second in `props`.

## packages/nsh/DOCUMENTATION.md

```markdown
| Settings sidebar layout | `packages/ui/src/components/sections/shared/SettingsSidebarLayout.tsx` | `src/ui/settings-sidebar-layout.tsx` | `isVSCode` is supplied by the host. Native layout and scroll events replace DOM measurement and listeners. No colocated React tests. |
```
