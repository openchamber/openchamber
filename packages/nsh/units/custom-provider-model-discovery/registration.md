# custom-provider-model-discovery registration

## packages/nsh/harness/Harness.tsx

```tsx
import { CustomProviderModelDiscoveryFixture } from "./fixtures/custom-provider-model-discovery";
```

```tsx
  ["custom-provider-model-discovery", CustomProviderModelDiscoveryFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { CustomProviderModelDiscoveryFixture } from "./custom-provider-model-discovery";
```

```ts
  ["custom-provider-model-discovery", CustomProviderModelDiscoveryFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/providers/CustomProviderModelDiscovery.tsx": {
      "module": "src/ui/custom-provider-model-discovery.tsx",
      "exports": {
        "CustomProviderModelDiscovery": "CustomProviderModelDiscovery"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Custom provider model discovery | `sections/providers/CustomProviderModelDiscovery.tsx` | `src/ui/custom-provider-model-discovery.tsx`: the review heading with matching, total and selected counts, select or deselect all visible, a search over id and names from nine models up (Escape clears it), a checkbox row per model with its context and output limits or "already added", the no-match line, Add selected and Cancel | The list's `max-h-[min(18rem,45dvh)]` is a fixed 288 pt (the 18rem side at the reference window); `preventOverscroll` (the ported `ScrollableOverlay` has none); Escape on an empty search is held by the field instead of reaching the dialog (`InputEscapeAction` binds Escape while the field has the focus) |
```

## Lifted props

None.

## Needs from other units

- `settings-section`: `SettingsCheckboxRow` with React's props (`checked`, `onChange`, `label` as an element, `description`, `disabled`, `ariaLabel`, a class, `testID`), and `SETTINGS_FIELD_LABEL_CLASS` and `SETTINGS_HELPER_CLASS` as NSH classes.
- `input`: an escape handler that lets Escape through when it has nothing to clear.
- `scrollable-overlay`: `preventOverscroll`.

## Fix pass

- New states, in both fixtures: `discovery-metadata` (limits and name from `metadata`, own output limit over the metadata one) and `discovery-empty` (no models: the no-match line, nothing to select or add). `discovery-many`'s last model carries a metadata name for the name search.
- interactions.json: search by metadata name, Escape clearing a query, deselect all on a filtered list, Space and Enter on a focused row, hover on a row, focus on Add, Tab from a row.
- Behavior test: Add's arguments with the initial selection, limit texts (own and metadata), the empty list, metadata-name search and Escape, deselect-all scoped to visible rows, keyboard toggling, a disabled added row, button and search names; the layout comparison must compare at least one node.
- No React tests exist for this module.
- The space bar is "Space" in interactions.json (no player in this checkout to confirm the key name).
