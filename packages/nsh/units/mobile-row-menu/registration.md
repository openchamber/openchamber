## packages/nsh/harness/Harness.tsx

```tsx
import { MobileRowMenuFixture } from "./fixtures/mobile-row-menu";
  ["mobile-row-menu", MobileRowMenuFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileRowMenuFixture } from "./mobile-row-menu";
  ["mobile-row-menu", MobileRowMenuFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/mobileSidebar/MobileRowMenu.tsx": {
      "module": "src/ui/mobile-row-menu.tsx",
      "exports": {
        "MobileRowMenu": "MobileRowMenu"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile row menu | `packages/ui/src/apps/mobileSidebar/MobileRowMenu.tsx` | `src/ui/mobile-row-menu.tsx` | The native context menu owns the hold and release; there are no DOM touch or click-capture listeners. It uses the platform's context anchor and compact presentation. |
```

## Lifted props

None. `defaultOpen` sets the initial menu state for the fixture. The wrapped row and the menu entries still come from the caller.

## Needs from other units

Exact keyboard popup placement would need a keyboard-anchor inset from `context-menu`. Its native keyboard anchor is at the row edge; React's keyboard helper adds an 8 px inset. The existing 2 px popup translation is already recorded in the context menu's layout notes.

The landed trigger adds a focus stop around the row and can restore focus there when the menu closes. Keeping focus on the row's own control would require the context menu to attach its trigger behavior directly to that control. React's plain `div` leaves the row as the only focus stop.

The interaction file covers the desktop key and press paths. Its step format cannot express a held touch or secondary click, which the behavior test drives directly.
