# sidebar-page-row: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SidebarPageRowFixture } from "./fixtures/sidebar-page-row";
```

```tsx
  ["sidebar-page-row", SidebarPageRowFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SidebarPageRowFixture } from "./sidebar-page-row";
```

```ts
  ["sidebar-page-row", SidebarPageRowFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/sidebar/pages/SidebarPageRow.tsx": {
      "module": "src/ui/sidebar-page-row.tsx",
      "exports": {
        "SidebarPageRow": "SidebarPageRow"
      }
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| sidebar-page-row | `components/session/sidebar/pages/SidebarPageRow.tsx` | `src/ui/sidebar-page-row.tsx` | The row is a focusable `button` with `accessibilityState.pressed` for `aria-pressed`; its start padding is the admitted `sessionTreeRowPaddingLeft(0)` as a number. `oc-selected` is `bg-oc-chat-background` with a `from-/to-interactive-selection` gradient and the selection foreground, as `icon-button` draws it; `oc-title-rest` is the derived `text-oc-title-rest`. The shortcut tooltip shows the lifted shortcut label (below) only when the page has a shortcut. `SidebarPage` is declared here with `icon: string` and `shortcut: string`, since `useSidebarPages` and the shortcut schema are not admitted. Not ported: `dir="auto"` on the label (NSH text takes its direction from the content). |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `shortcutLabel` | `formatShortcutForDisplay(getEffectiveShortcutCombo(page.shortcut, useUIStore.shortcutOverrides), '')` (`lib/shortcuts`) | no tooltip |

## Needs from other units

- `guest-rail-icon` (not written yet): `GuestIcon` with React's props (`icon`, `iconSrc`, `className` as `class`).
