# Sidebar top bar registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SidebarTopBarFixture, SidebarTopBarScaledFixture } from "./fixtures/sidebar-top-bar";
  ["sidebar-top-bar", SidebarTopBarFixture],
  ["sidebar-top-bar-scaled", SidebarTopBarScaledFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SidebarTopBarFixture, SidebarTopBarScaledFixture } from "./sidebar-top-bar";
  ["sidebar-top-bar", SidebarTopBarFixture],
  ["sidebar-top-bar-scaled", SidebarTopBarScaledFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/SidebarTopBar.tsx": {
      "module": "src/ui/sidebar-top-bar.tsx",
      "exports": {
        "SidebarTopBar": "SidebarTopBar"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Sidebar top bar | `layout/SidebarTopBar.tsx` | `src/ui/sidebar-top-bar.tsx`: logical insets, native drag regions and the trailing actions slot | The host supplies the measured header and controls dimensions. NSH uses slot children and a `ViewRef` in place of a DOM portal target. |
```

## Lifted props

| Prop | React source | Default |
| --- | --- | --- |
| `headerHeight` | `components/layout/Header.tsx` publishes `--oc-header-height`; `styles/design-system.css` defines its initial value. | `56` |
| `titlebarStartInset` | `components/layout/Header.tsx` publishes `--oc-titlebar-start-inset` in the current layout direction. | `0.75rem` |
| `titlebarControlsWidth` | `components/layout/titlebarControlsWidth.ts` distributes the width measured by `TitlebarLeftControls`. Pass the measured width before the `0.5rem` gap. | `5.5rem` |
| `rootFontSize` | `components/providers/ThemeProvider.tsx` sets the root font size. Pass the size in points so the `rem` insets follow the interface font scale. | `16` |
| `dragEnabled` | `index.css` turns `.app-region-drag` off under `.oc-dialog-open` or `.oc-menu-open`. The host passes `false` while an overlay needs those pointer events. | `true` |

`actionsSlotRef` accepts the same callback or object ref shape with `ViewRef` as its target. The host passes the actions as `children`; in React it places them in that slot via `createPortal`.

Both fixture registries expose the 24-point root font frame. The layout assertions require a tagged node on both sides and compare width as well as height and fill. Native window dragging needs verification in a desktop shell; the fixture asserts slot placement and interaction instead.
