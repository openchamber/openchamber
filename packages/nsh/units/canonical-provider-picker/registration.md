# canonical-provider-picker registration

## packages/nsh/harness/Harness.tsx

```tsx
import { CanonicalProviderPickerFixture } from "./fixtures/canonical-provider-picker";
```

```tsx
  ["canonical-provider-picker", CanonicalProviderPickerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { CanonicalProviderPickerFixture } from "./canonical-provider-picker";
```

```ts
  ["canonical-provider-picker", CanonicalProviderPickerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/providers/CanonicalProviderPicker.tsx": {
      "module": "src/ui/canonical-provider-picker.tsx",
      "exports": {
        "CanonicalProviderPicker": "CanonicalProviderPicker"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| CanonicalProviderPicker | `components/sections/providers/CanonicalProviderPicker.tsx` | `src/ui/canonical-provider-picker.tsx`: on desktop a `DropdownTrigger` that opens a `DropdownMenu` with a `Command` (None first, search by name or id that drops None, "loading" or "no match" when nothing is left, Return or a press chooses and closes, Escape closes and clears the search, ArrowDown moves the highlight, Home/End jump); on a phone an outline `Button` that opens a `MobileOverlayPanel` with `MobileSheetSearch` and a `MobileSheetRow` per provider | The render limit of 200 rows and its `IntersectionObserver` that raises it at the list's end: NSH has no intersection observer and the landed `Command` owns its list, so every row is rendered (the provider catalog is about a hundred rows, and the behavior test searches a 320-row list to its end). React's `CommandInput autoFocus`, the search bar and its separators take no test id in the landed `Command` (its row says so), so `interactions.json` opens and keys through the menu and the search states are proved by the behavior test through the field's accessible name. React's `Command` `onKeyDown` stop-propagation and the mobile `MobileOverlayPanel` back-layer/scroll-lock wiring are the landed units' behavior. The content's `max-h-[min(var(--available-height),24rem)]` is `max-h-[384px]` and `w-[var(--anchor-width)]` is the trigger's measured width (the menu keeps itself on screen). `useDeviceInfo().isMobile` is the `isMobile` prop; the React fixture cannot force the phone layout (page-wide device detection), so the phone branch is proved only by the behavior test (`host.params.mobile`). The `CustomProviderForm.test.tsx` callers that keep an inherited canonical id when the shown value is None are form policy outside this unit; the picker's part, that None reports the empty id, is ported. The 320-row React test's 200-row window is the gap above; its search and no-match assertions carry over |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `isMobile?: boolean` (default `false`, React's desktop default) | `useDeviceInfo().isMobile` from `lib/device` (not in `shared-modules.json`; reads `window`, media queries and the runtime surface) |

`ConnectableProvider` is declared in the unit with React's shape (`{ id, name }`): `components/sections/providers/connectableProviders.ts` is not in `shared-modules.json`.

## States

`src/ui/canonical-provider-picker.states.ts` lists the closed desktop states (none, selected, unknown id, unlisted value with a failed provider list, long selected name, loading, empty, disabled, narrow, RTL with an Arabic provider name, 320 providers) and both fixtures draw them through the same props. Open, filtered, keyboard and hover states are in `interactions.json`.

## Needs from other units

- `command` (`src/ui/command.tsx`): a test id on the search field (`${testID}-input`), so `interactions.json` can type into it and the React fixture can tag the field's `command-input`; today the search bar takes none and typed filter states live only in the behavior test.
- `dropdown-menu`: an `anchorWidth` option (React's `--anchor-width`), so a popup can take its trigger's width without the picker measuring it.
