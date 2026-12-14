# guest-model-picker: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { GuestModelPickerFixture } from "./fixtures/guest-model-picker";
```

```tsx
  ["guest-model-picker", GuestModelPickerFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { GuestModelPickerFixture } from "./guest-model-picker";
```

```ts
  ["guest-model-picker", GuestModelPickerFixture],
```

### packages/nsh/ui-units.json

```json
    "components/layout/GuestModelPicker.tsx": {
      "module": "src/ui/guest-model-picker.tsx",
      "exports": {
        "GuestModelPicker": "GuestModelPicker"
      }
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| guest-model-picker | `components/layout/GuestModelPicker.tsx` | `src/ui/guest-model-picker.tsx` | Reads the admitted `useUIStore` (hidden models, favorites, provider order, `isMobile`), `useConfigStore` (`selectProvidersForDirectory`) and `useGuestsStore` (the guest's name) through the state binding; the pending request, its load failure, readiness, the favorite and recent lists and the device check are lifted (below). The loading row's `role="status"` is `accessibilityLiveRegion="polite"`. `w-[min(424px,calc(100vw-2rem))]` is `max-w-[424px]` inside the dialog layer's own padding. `dir="auto"` on the guest name is dropped. The fixture opens one picker per run, chosen by `host.params.state` (React: `?state=`), `guest-picker-ready` by default. |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `request` | `useGuestModelPickStore` `request` (`lib/guests/model-pick.ts`) | nothing is drawn, as React draws nothing without a request |
| `loadFailed` | `useGuestModelPickStore` `loadFailed` (same module) | `false` |
| `readiness` | `useOpenCodeReadiness('models', directory, true)` (`hooks/useOpenCodeReadiness.ts`) | not ready, not unavailable: the loading row |
| `favoriteModels`, `recentModels` | `useModelLists(directory)` (`hooks/useModelLists.ts`) | empty |
| `deviceIsMobile` | `useDeviceInfo().isMobile` (`lib/device.ts`) | `false` |

## Needs from other units

- `model-picker-list` (not written yet): used with React's props (including `maxHeightClassName`, `sectionRail`, `onReorderProvider`) plus `testID`; `ModelPickerEntry` is imported from it as a type.
