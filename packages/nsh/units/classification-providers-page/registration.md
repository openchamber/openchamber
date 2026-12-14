# classification-providers-page registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ClassificationProvidersPageFixture } from "./fixtures/classification-providers-page";
  ["classification-providers-page", ClassificationProvidersPageFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ClassificationProvidersPageFixture } from "./classification-providers-page";
  ["classification-providers-page", ClassificationProvidersPageFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/classification/ClassificationProvidersPage.tsx": {
      "module": "src/ui/classification-providers-page.tsx",
      "exports": {
        "ClassificationProvidersPage": "ClassificationProvidersPage"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Classification providers page | `sections/classification/ClassificationProvidersPage.tsx` | `src/ui/classification-providers-page.tsx`: the classifier settings page (docs link, load error, unavailable note, the status line, the source radio group with each source's usable or missing-key description and the link to its provider, the TypeSafe token and Gemini key fields, the test button, the custom endpoint fields; enterprise and remote locks), saving through `reportSettingsSaveState` | `type="password"` has no secure entry in the shared `Input`. The missing-key link's `stopPropagation` has no counterpart (an NSH press on the link does not reach the radio option). The token and Gemini key fields are one `KeyField`, as React's two copies of the same markup |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `routing?: ClassificationRouting` | `useClassificationStore` on `ClassificationTarget`'s store (`components/sections/classification/classification-target.ts`, `stores/useRoutingStore.ts`): `available`, `loaded`, `loadError`, `classifier`, `tokenPresent`, `geminiKeyPresent`, `customEndpoint`, `enterpriseMode`, `load`, `setClassifierSource`, `setToken`, `clearToken`, `setGeminiKey`, `clearGeminiKey` | Only the title and description |
| `hubLocked?: boolean` | `useEnterpriseMode()` (`stores/useEnterprisePolicyStore.ts`) | `false` |
| `remoteTarget?: boolean` | `Boolean(React.useContext(ClassificationTarget).directory)` | `false` |
| `sourceName?: (source) => string \| null` | `useClassifierSourceName` (`components/sections/classification/classifierSources.ts`) | No fallback name |
| `openExternalUrl?: (url) => void` | `openExternalUrl` (`lib/url.ts`) | `openUrl` |

## Needs from other units

- settings-section: `SettingsRadioOption` with `testID` and `description` as an element; `SettingsFieldRow` with `label={null}`; `SettingsSection` with `testID`.
- settings-page-layout: `SettingsPageLayout` with `testID`.
- custom-endpoint-fields, classifier-test-button: React's props (they read the same routing store, so they will need it lifted the same way).
- input: a secure (password) entry.
