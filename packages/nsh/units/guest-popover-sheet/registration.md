# Guest popover sheet registration

## Lifted props

- `ownerFrame?: { readonly blocked: boolean } | null` replaces the DOM iframe and `guestPopoverOwnerBlocked` / `watchGuestPopoverOwner` from `@/lib/guests/popovers`. Pass `blocked` as a reactive getter. An absent, null, or blocked owner closes the sheet. The host supplies the owner state and excludes this sheet itself from the blocking condition, replacing React's `data-guest-popover-overlay` selector.

## Needs from other units

- `MobileOverlayPanel` uses the interface direction for its title. To match React's `dir="auto"` for guest names that read in the opposite direction, its title needs first-strong direction handling.
- The native dialog can autofocus Close. React's `MobileOverlayPanel` leaves focus where it was. Matching the initial focus requires a change to the shared panel.

## Fixture captures

The overlay fills the window. Use the default viewport for `guest-popover-sheet` and the state aliases from `guestPopoverSheetStates`. Use a 320 × 800 viewport for `guest-popover-sheet-narrow`. The interaction scripts start with the alias in `from`.

## `packages/nsh/harness/Harness.tsx`

```ts
import { GuestPopoverSheetFixture } from "./fixtures/guest-popover-sheet";
import { guestPopoverSheetStates } from "../src/ui/guest-popover-sheet.states";
  ["guest-popover-sheet", GuestPopoverSheetFixture],
  ...guestPopoverSheetStates.map(({ id }) => [id, GuestPopoverSheetFixture] as const),
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { GuestPopoverSheetFixture } from "./guest-popover-sheet";
import { guestPopoverSheetStates } from "../../../src/ui/guest-popover-sheet.states";
  ["guest-popover-sheet", GuestPopoverSheetFixture],
  ...guestPopoverSheetStates.map(({ id }) => [id, GuestPopoverSheetFixture] as const),
```

## `packages/nsh/ui-units.json`

```json
    "components/layout/GuestPopoverSheet.tsx": {
      "module": "src/ui/guest-popover-sheet.tsx",
      "exports": {
        "GuestPopoverSheet": "GuestPopoverSheet"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Guest popover sheet | `layout/GuestPopoverSheet.tsx` | `src/ui/guest-popover-sheet.tsx`: fixed-height clipped guest content in the mobile overlay panel; closes when its owner is missing or blocked | The native host supplies owner availability in place of iframe and DOM modal observation. The desktop guest preview tests belong to `GuestPopover`. |
```
