# custom-provider-form registration

## packages/nsh/harness/Harness.tsx

```tsx
import { CustomProviderFormFixture } from "./fixtures/custom-provider-form";
```

```tsx
  ["custom-provider-form", CustomProviderFormFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { CustomProviderFormFixture } from "./custom-provider-form";
```

```ts
  ["custom-provider-form", CustomProviderFormFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/providers/CustomProviderForm.tsx": {
      "module": "src/ui/custom-provider-form.tsx",
      "exports": {
        "CustomProviderForm": "CustomProviderForm"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "checkbox-blank-circle",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; `checkbox-blank-circle.svg` is committed.

```ts
import icon_checkbox_blank_circle from "./checkbox-blank-circle.svg";
```

```ts
  "checkbox-blank-circle": icon_checkbox_blank_circle,
```

## packages/nsh/DOCUMENTATION.md

```md
| CustomProviderForm | `components/sections/providers/CustomProviderForm.tsx` | `src/ui/custom-provider-form.tsx`: the custom provider form: provider id, protocol, name, icon toggles, logo upload, base URL and masked API key with their errors and the remote-credentials warning; the canonical provider picker with its inherited / unavailable note; model discovery with its error and picker; model rows; headers (add, remove but never the last); the client certificate collapsible (opened by a certificate or a certificate error), with a masked passphrase; back, disconnect and create / update, validated by packages/ui's `validateCustomProvider` | There is no form element: Save is a press on the submit button. The discovery request, the remote location, the pending provider creation, the provider logo lookup, the icon list, logo upload support and the picked logo's preview are lifted props (see registration.md); without `discoverModels` discovery fails with React's message. The fixture shows one form per page, chosen by `host.params.state` / `?state=` |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `remote?: boolean` (default `false`) | `Boolean(nodeIdOfLocation(directory))` (`lib/locations/location`) |
| `isProviderCreationPending?: (id) => boolean` (default `false`) | `providerCreationAttempt(directory, id).pending()` (`components/sections/providers/provider-creation-attempt`) |
| `hasProviderLogo?: (providerId) => boolean` (default `false`) | `useProviderLogo(providerId).hasLogo` (`hooks/useProviderLogo`) |
| `customProviderIcons?: { id, icon }[]` (default none) | `CUSTOM_PROVIDER_ICONS` (`lib/customProviderIcons`, which imports `runtime-fetch`) |
| `logoUploadSupported?: boolean` (default `true`) | `providerLogoUploadSupported()` (`lib/customProviderLogos`; false only in VS Code) |
| `logoPreviewUrl?: (file) => string \| null` | `URL.createObjectURL(file)` for the picked logo |
| `discoverModels?: (request, directory) => Promise<DiscoveredModel[]>` | the `runtimeFetch` POST to `/api/provider/discover-models` (or `/machine`) with React's body, parsed by `modelDiscoveryResponseSchema` |

The stored custom logo comes from `useUIStore.customProviderLogos` through the state binding, as in React. `CatalogProviders` keeps React's type.

## Needs from other units

- `settings-section` (not written yet): `SettingsSection` (`title`, `settingsItem`, `contentClassName`, children, `testID`), `SettingsStackedField` (`label`, `info`, `description`, `descriptionPlacement`, `settingsItem`, children) and `SETTINGS_FIELDS_STACK_CLASS`, `SETTINGS_FIELD_LABEL_CLASS`, `SETTINGS_HELPER_CLASS`, `SETTINGS_ICON_BUTTON_CLASS`, `SETTINGS_CONTROL_CLUSTER_CLASS`, `SETTINGS_SECTION_TITLE_CLASS` as NSH classes.
- `settings-info-hint` (not written yet): `SettingsInfoHint` with a text child.
- `provider-logo-image-control` (not written yet): `ProviderLogoImageControl` with `preview`, `busy`, `onPick(file)`, `onRemove`.
- `custom-provider-model-discovery`, `custom-provider-model-row` (not written yet): React's props; the row's `ModelTextField` type.
- `canonical-provider-picker` (written on its own branch): imported with React's props.
