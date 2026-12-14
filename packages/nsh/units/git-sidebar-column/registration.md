## `packages/nsh/harness/Harness.tsx`

```tsx
import { GitSidebarColumnFixture } from "./fixtures/git-sidebar-column";
  ["git-sidebar-column", GitSidebarColumnFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { GitSidebarColumnFixture } from "./git-sidebar-column";
  ["git-sidebar-column", GitSidebarColumnFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/GitSidebarColumn.tsx": {
      "module": "src/ui/git-sidebar-column.tsx",
      "exports": {
        "GitSidebarColumn": "GitSidebarColumn"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Git sidebar column | `views/git/GitSidebarColumn.tsx` | `src/ui/git-sidebar-column.tsx`: the shared Git sidebar width, a logical divider and the ported resize grip | The parent supplies its width to reserve 360 pt for the diff. The grip uses the native `adjustable` role and native drag cancellation. Chromium's window listeners and WSLg pen relay have no native counterpart in this wrapper. |
```

## Lifted props

- `containerWidth` supplies the row's available width. React's `ResizableSidebarColumn` reads it from `parentElement.clientWidth` and uses a CSS maximum to fit the sidebar before interaction. Without a known row width, NSH uses the saved width clamped to Git's 200 to 560 pt range.
- The width, setter, default and clamp come from the admitted `@/stores/useUIStore` module.

## Needs from other units

- `resizable-sidebar-column` handles release outside the grip and commits on responder termination. Window deactivation and mixed mouse/pen input rely on the native backend terminating or routing the gesture; Chromium's `useWindowPointerRelease` and WSLg pen relay are browser-specific.
- The landed resize grip does not set the column-resize cursor. Its owner can set `cursor: "col-resize"` on the grip itself.
