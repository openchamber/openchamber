# model-multi-select registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ModelMultiSelectFixture } from "./fixtures/model-multi-select";
```

```tsx
  ["model-multi-select", ModelMultiSelectFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ModelMultiSelectFixture } from "./model-multi-select";
```

```ts
  ["model-multi-select", ModelMultiSelectFixture],
```

## packages/nsh/ui-units.json

The codemod wrote the first entry; `generateInstanceId` is the module's other export and the unit exports it too.

```json
    "components/multirun/ModelMultiSelect.tsx": {
      "module": "src/ui/model-multi-select.tsx",
      "exports": {
        "ModelMultiSelect": "ModelMultiSelect",
        "generateInstanceId": "generateInstanceId"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ModelMultiSelect | `components/multirun/ModelMultiSelect.tsx` | `src/ui/model-multi-select.tsx`: the add trigger (label, icon, aria label, hover tooltip, disabled at the maximum except single-select), the model list popup (`ModelPickerList`) above or below it with React's available-height and width rules, closing on an outside press, Escape or a second press; chips numbered per repeated model with remove, a variant `Select` for models with variants, and the min/max validation line | The popup is an `Overlay` anchored to the trigger for both `portal` and inline placement: NSH has no DOM portal, and the overlay already sits at the trigger's page coordinates; the inline top placement's room is measured to the window top instead of the nearest scrolling ancestor (no computed styles in NSH). The chip's remove button has no accessible name, as in React. Store, hook and space values are optional props, read from React's sources when the caller passes no `providers` (see registration.md). The React fixture sets `useConfigStore.providers` with partial provider objects (only what the picker reads) |
```

## Lifted props

Each of these is optional. A caller that passes `providers` (the fixture) supplies them all itself; without `providers` the unit reads React's own sources, so the overview's, the parallel composer's and the ask dialog's pickers list the real catalog.

| Prop | Stands for (read when `providers` is absent) |
|---|---|
| `providers?: ModelPickerProvider[]` | `useConfigStore(state => selectProvidersForDirectory(state, useRemoteCatalogDirectory(spaceTarget?.directory)))` (`stores/useConfigStore`, `lib/locations/useRemoteCatalogDirectory`) |
| `providerOrder?: string[]`, `onProviderOrderChange?` | `useUIStore.providerOrder`, `useUIStore.setProviderOrder` |
| `favoriteModels?`, `recentModels?` | `useModelLists(catalogDirectory)` (`hooks/useModelLists`): `favoriteModelsList`, `recentModelsList` |
| `hiddenModels?` | `useUIStore.hiddenModels` |
| `isFavoriteModel?`, `onToggleFavoriteModel?` | `useUIStore.isFavoriteModel`, `useUIStore.toggleFavoriteModel` |
| `isMobile?: boolean` | `useUIStore.isMobile` |
| `space?` | `useSpaceModelPicker(spaceTarget, providers, setIsOpen)` (`lib/spaces/useSpaceModelPicker`), passed to `ModelPickerList` as React does |

The three React hooks run as one hook under `useHook`. `spaceTarget` is React's `SpaceTarget`.

## Unadmitted modules used

`lib/locations/useRemoteCatalogDirectory`, `hooks/useModelLists`, `lib/spaces/useSpaceModelPicker` (and through it `lib/spaces/space-model-offer`).

## Needs from other units

- `model-picker-list` (`src/ui/model-picker-list.tsx`, not written yet): `ModelPickerList` with React's props (`providers`, `providerOrder`, `favoriteModels`, `recentModels`, `hiddenModels`, `space`, `searchQuery`, `onSearchQueryChange`, `onSelect`, `labels`, `selectionCount`, `disabled`, `maxHeightClassName`, `maxHeightStyle` with a numeric `maxHeight`, `sectionRail`, `stickyHeaders`, `onReorderProvider`, `tooltipsEnabled`, `isFavorite`, `onToggleFavorite`, `onEscape`) and the types `ModelPickerEntry` (with `model.name`) and `ModelPickerProvider` (with `models`).
