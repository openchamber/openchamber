# provider-form-fields registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProviderFormFieldsFixture } from "./fixtures/provider-form-fields";
```

```tsx
  ["provider-form-fields", ProviderFormFieldsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProviderFormFieldsFixture } from "./provider-form-fields";
```

```ts
  ["provider-form-fields", ProviderFormFieldsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/providers/ProviderFormFields.tsx": {
      "module": "src/ui/provider-form-fields.tsx",
      "exports": {
        "ProviderFormFields": "ProviderFormFields"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ProviderFormFields | `components/sections/providers/ProviderFormFields.tsx` | `src/ui/provider-form-fields.tsx`: a provider auth form's fields: label (title or key) and description; option lists as a `Select` (option descriptions after a middle dot) with "Other" and a text field for typed values when the field allows them; booleans as a checkbox; other fields as a text input showing only string values (numbers start empty, as in React); external fields as an Open button | The boolean control is the app's `Checkbox` (14 px, themed) where React draws the browser's native checkbox. `openExternalUrl` is NSH's `openUrl` unless the host passes `onOpenExternalUrl`. `visibleFields` and `fieldLabel` (`provider-oauth.ts`, not in `shared-modules.json`) are lifted props; without them every field shows and the label is `title ?? key` |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `visibleFields?: (fields, values) => FormField[]` (default: every field) | `visibleFields` of `components/sections/providers/provider-oauth.ts` (the `hidden` and `when` rules) |
| `fieldLabel?: (field) => string` (default `field.title ?? field.key`) | `fieldLabel` of `provider-oauth.ts` |
| `onOpenExternalUrl?: (url) => void` (default NSH `openUrl`) | `openExternalUrl` of `lib/url` |

## Needs from other units

- `settings-section` (`src/ui/settings-section.tsx`, not written yet): `SETTINGS_SELECT_ROW_TRIGGER_CLASS` as an NSH class string for a select trigger.
