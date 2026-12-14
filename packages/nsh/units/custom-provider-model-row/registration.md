# custom-provider-model-row registration

### packages/nsh/harness/Harness.tsx

```tsx
import { CustomProviderModelRowFixture } from "./fixtures/custom-provider-model-row";
  ["custom-provider-model-row", CustomProviderModelRowFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { CustomProviderModelRowFixture } from "./custom-provider-model-row";
  ["custom-provider-model-row", CustomProviderModelRowFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/providers/CustomProviderModelRow.tsx": {
      "module": "src/ui/custom-provider-model-row.tsx",
      "exports": {
        "CustomProviderModelRow": "CustomProviderModelRow"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Custom provider model row | `sections/providers/CustomProviderModelRow.tsx` | `src/ui/custom-provider-model-row.tsx`: the collapsible model row (title, ID, summary, remove) and its editor (ID, name, limits, prices, variants, capabilities, image generation, tools, the metadata source), on `Input`, `SettingsCheckboxRow`, `SettingsInfoHint` | `@xl:grid-cols-2` is a container query: NSH has none, so the row measures its own width and lays the paired fields in two columns from 576 pt (36rem), the width React's container reaches at the same point when the row fills it. `inputMode="numeric"`/`"decimal"` (the shared `Input` has no keyboard type), `aria-controls` and the `useId` id (no element ids), `type="button"` (no forms) |
```

## Lifted props

None.

## Needs from other units

- input: a keyboard type (`inputMode` numeric and decimal) for the limit and price fields, and the field's radius from its class (React's `rounded-md` is 6 px, the shared `Input` draws 7).

The fixtures share model states and drive the original React row and the native row with controlled inputs. The disclosure's accessible name includes the visible title, separate model ID, and summary. The native tests require React layout entries for every row and disclosure and check keyboard activation, callback arguments and the resulting field values. No React test mounts the row directly.
