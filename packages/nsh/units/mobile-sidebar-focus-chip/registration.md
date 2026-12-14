## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileSidebarFocusChipFixture } from "./fixtures/mobile-sidebar-focus-chip";
  ["mobile-sidebar-focus-chip", MobileSidebarFocusChipFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MobileSidebarFocusChipFixture } from "./mobile-sidebar-focus-chip";
  ["mobile-sidebar-focus-chip", MobileSidebarFocusChipFixture],
```

## `packages/nsh/ui-units.json`

```json
    "apps/mobileSidebar/MobileSidebarFocusChip.tsx": {
      "module": "src/ui/mobile-sidebar-focus-chip.tsx",
      "exports": {
        "MobileSidebarFocusChip": "MobileSidebarFocusChip"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Mobile sidebar focus chip | `apps/mobileSidebar/MobileSidebarFocusChip.tsx` | `src/ui/mobile-sidebar-focus-chip.tsx`: shows the attention filter and clears it on activation | The host owns focus and resets it when the sidebar closes. The browser title becomes a native tooltip; the native press needs no CSS `touch-action`. |
```

## Lifted props

Both props stand for `@/components/session/sidebar/sections/sectionActions`:

- `focus?: { filter: "attention" } | null` carries `useSidebarSectionsUiStore`'s `focus` slice. Omit it or pass `null` for the default all-sessions view.
- `clearSidebarFocus?: () => void` carries `clearSidebarFocus`. The sidebar owner clears the same focus when it closes. The chip has no action to call if the callback is omitted.
- `coarsePointer` lets the surface provide the equivalent of the browser's coarse-pointer media query. With no override the native phone and tablet idioms provide the touch target; native tooltip display still follows the input device.

## Fixture

The matrix uses French for the longer caption and mirrors the RTL frame independently. The standalone `mobile-sidebar-focus-chip-live-empty` and `mobile-sidebar-focus-chip-touch` cases mount the actual React chip with no store focus. They use the real focus action and mobile sidebar reset; the native fixture uses matching signals and records activation. Replay the touch case in a browser configured with a coarse pointer.

All three `MobileSidebarFocusChip.test.tsx` cases map to native assertions: no rendered chip before focus; the exact caption and accessible name followed by one clear action and disappearance; and an explicit sidebar reset that removes the chip without invoking its clear action. Tab moves actual focus to the first chip, and Enter and Space invoke the same action once.
