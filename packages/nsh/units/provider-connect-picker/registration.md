# provider-connect-picker registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProviderConnectPickerFixture } from "./fixtures/provider-connect-picker";
```

```tsx
  ["provider-connect-picker", ProviderConnectPickerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProviderConnectPickerFixture } from "./provider-connect-picker";
```

```ts
  ["provider-connect-picker", ProviderConnectPickerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/providers/ProviderConnectPicker.tsx": {
      "module": "src/ui/provider-connect-picker.tsx",
      "exports": {
        "ProviderConnectPicker": "ProviderConnectPicker"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Provider connect picker | `sections/providers/ProviderConnectPicker.tsx` | `src/ui/provider-connect-picker.tsx`: loading or failed list, the search, popular providers as cards (recommended pill, note) and the custom card, the other providers behind Show all as rows, ranked search results (`@/lib/search/fuzzySearch`) with the custom provider for its words, no results | The card and row grids' container queries (`@xl:grid-cols-2 @3xl:grid-cols-3`) are a measured wrap: 1, 2 or 3 columns from the grid's own width at 36 and 48 rem. The note keys are checked against the seven popular notes before `t()`, since `t` takes literal keys |
```

## Lifted props

- `splitConnectableProviders?` stands for `components/sections/providers/connectableProviders` (`splitConnectableProviders`, `POPULAR_PROVIDERS`). Absent, nothing is popular: every provider is behind Show all.

## Needs from other units

- `settings-cards`: `SettingsCard` (`icon`, `title`, `badges`, `description`, `onOpen`, `testID`), `SettingsAddCard` (`label`, `hint`, `onClick`, `testID`), `SettingsCardPill` (`tone`, children), `SettingsCardSearch` (`value`, `onChange`, `placeholder`, `testID`). `SETTINGS_CARD_GRID_CLASS` is not used (a grid class has no NSH counterpart).
- `settings-section`: `SettingsSection` (`title`, `settingsItem`, `testID`, children).
