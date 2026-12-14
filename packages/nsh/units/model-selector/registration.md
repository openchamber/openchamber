# model-selector registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ModelSelectorFixture, ModelSelectorLoadingFixture, ModelSelectorMobileFixture, ModelSelectorUnavailableFixture } from "./fixtures/model-selector";
```

```tsx
  ["model-selector", ModelSelectorFixture],
  ["model-selector-loading", ModelSelectorLoadingFixture],
  ["model-selector-unavailable", ModelSelectorUnavailableFixture],
  ["model-selector-mobile", ModelSelectorMobileFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ModelSelectorFixture, ModelSelectorLoadingFixture, ModelSelectorMobileFixture, ModelSelectorUnavailableFixture } from "./model-selector";
```

```ts
  ["model-selector", ModelSelectorFixture],
  ["model-selector-loading", ModelSelectorLoadingFixture],
  ["model-selector-unavailable", ModelSelectorUnavailableFixture],
  ["model-selector-mobile", ModelSelectorMobileFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/agents/ModelSelector.tsx": {
      "module": "src/ui/model-selector.tsx",
      "exports": {
        "ModelSelector": "ModelSelector"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "openchamber",
  "pencil-ai",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_openchamber from "./openchamber.svg";
import icon_pencil_ai from "./pencil-ai.svg";
```

```ts
  "openchamber": icon_openchamber,
  "pencil-ai": icon_pencil_ai,
```

The SVG files `src/ui/icons/openchamber.svg` and `pencil-ai.svg` (written by `node tools/icons.mjs`) are committed.

### packages/nsh/DOCUMENTATION.md

```md
| Model selector | `sections/agents/ModelSelector.tsx` | `src/ui/model-selector.tsx`: the inline trigger (provider logo, auto or placeholder mark, name from the config store's catalog or the model ID, chevron), compact, disabled, a trigger tooltip, loading and unavailable states, the thinking level trigger with React's tone classes, the phone trigger and sheet; the picker is `model-picker-list` with React's props (pending thinking levels per row, ←/→ cycling mirrored right to left, select, select none, favourites, recents, provider order through `useUIStore`) | `dropdownPortalToBody` (NSH menus open in the overlay layer); the `title` attribute in compact mode is a hover tooltip; `max-w-[min(48vw,16rem)]` is 256 points (no viewport units); the row thinking button's `onMouseDown` focus guard (`focusable={false}`) |
```

## Lifted props

- `remote?: boolean` ← `lib/locations/location.ts` `Boolean(nodeIdOfLocation(directory))`; absent, `false` (a local directory).
- `readiness?: { isReady, isUnavailable }` ← `hooks/useOpenCodeReadiness.ts` `useOpenCodeReadiness('models', directory, true)`; absent, the unit runs that hook itself on `directory`, as React's ModelSelector does (before the catalog loads: a spinner and "Loading..." unless a model is selected).
- `autoReady?: boolean` ← `stores/useRoutingStore.ts` `selectAutoReady`; absent, `false` (the store's initial state).
- `spaceCatalogDirectory?: string` ← `lib/locations/useRemoteCatalogDirectory.ts` `useRemoteCatalogDirectory(spaceDirectory)`; absent, `undefined`.
- `hiddenModels?: { providerID, modelID }[]` ← `hooks/useProviderModelVisibility.ts` `.hiddenModels`; absent, `[]`.
- `favoriteModelsList?`, `recentModelsList?: ModelPickerEntry[]` ← `hooks/useModelLists.ts`; absent, `[]`.
- `space?: SpaceModelPicker | null` ← `lib/spaces/useSpaceModelPicker.ts`; absent, `null`. The caller opens the picker for a space journey; the unit does not get a `setOpen` back from it.
- `deviceIsMobile?: boolean` ← `lib/device.ts` `useDeviceInfo().isMobile`; absent, `false`.

`useConfigStore` (providers, `loadProviders`) and `useUIStore` (`isMobile`, favourites, recents, provider order) are admitted and read directly.

## Needs from other units

- model-picker-list: forward `testID` to its root (the interactions wait for `<state>-picker`), take `maxHeightClass` (React's `maxHeightClassName`), and call `onVariantKey(event, entry)` with `{ key, shiftKey, altKey, ctrlKey, metaKey, isComposing }` and treat `true` as handled.
- thinking-level-menu: take `trigger` as an NSH element and open from it, as React's `ThinkingLevelMenu` does.
- dropdown-menu: while open it binds the arrow keys for item navigation; the model list has no menu items, so the binding must not swallow the list's own arrow keys.
