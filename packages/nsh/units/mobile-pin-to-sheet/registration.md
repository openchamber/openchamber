# Mobile Pin to sheet registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MobilePinToSheetFixture } from "./fixtures/mobile-pin-to-sheet";
import { mobilePinToSheetStates } from "../src/ui/mobile-pin-to-sheet.states";
  ["mobile-pin-to-sheet", MobilePinToSheetFixture],
  ...mobilePinToSheetStates.map(({ id }) => [id, MobilePinToSheetFixture] as const),
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobilePinToSheetFixture } from "./mobile-pin-to-sheet";
import { mobilePinToSheetStates } from "../../../src/ui/mobile-pin-to-sheet.states";
  ["mobile-pin-to-sheet", MobilePinToSheetFixture],
  ...mobilePinToSheetStates.map(({ id }) => [id, MobilePinToSheetFixture] as const),
```

## packages/nsh/ui-units.json

```json
    "apps/mobileSidebar/MobilePinToSheet.tsx": {
      "module": "src/ui/mobile-pin-to-sheet.tsx",
      "exports": {
        "MobilePinToSheet": "MobilePinToSheet"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "unpin",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_unpin from "./unpin.svg";
  "unpin": icon_unpin,
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile Pin to sheet | `packages/ui/src/apps/mobileSidebar/MobilePinToSheet.tsx` | `src/ui/mobile-pin-to-sheet.tsx`: pin destinations, selection, dismissal, Unpin and new-list handoff | Sidebar stores and actions come from the owner through props. The shared `MobileSheetRow` takes a plain label and has no per-label `dir="auto"` prop. There are no colocated React tests. |
```

## Lifted props

| Prop | React source | Default |
|---|---|---|
| `pinToRequest` | `components/session/sidebar/sections/sectionActions.ts`, `useSidebarSectionsUiStore().pinToRequest` | `null`, so the sheet is closed |
| `pinLists` | `stores/useSessionDisplayStore.ts`, `useSessionDisplayStore().pinLists` | Empty list |
| `canAddSidebarSection` | `components/session/sidebar/sections/sectionActions.ts`, `canAddSidebarSection(useSessionDisplayStore().sections)` | `true`, matching the built-in sections. The unit also checks the shared pin-list limit. |
| `closePinToRequest` | `components/session/sidebar/sections/sectionActions.ts`, `closePinToRequest` | No callback |
| `requestNewPinList` | `components/session/sidebar/sections/sectionActions.ts`, `requestNewPinList` | No callback |

The owner supplies `closePinToRequest` when it passes an active request. Supply `requestNewPinList` if creation is available; set `canAddSidebarSection` to `false` when there is no creation flow.

## Needs from other units

- `MobileSheetRow`: first-strong direction for user-named lists (`<span dir="auto">` in React). The landed row takes a plain `label` and does not expose a label direction override.
- `MobileOverlayPanel`: React leaves focus where it was on open. The landed panel inherits the native dialog's initial focus and focus containment.

## Fixture captures

Each state has a fixture alias because the sheet is modal and takes the viewport. Use the `from` alias in `interactions.json` to select the starting state on both sides. Capture the narrow alias at 320 × 800; the other states use 1280 × 800. The default alias renders `mobile-pin-to-sheet-base` for `react.{light,dark}.layout.json`.

After a destination is chosen, both fixtures reopen with that destination selected. A row held from a previous request is ignored if the active request changes before its press is dispatched.
