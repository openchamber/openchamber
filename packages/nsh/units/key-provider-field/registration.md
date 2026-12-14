# key-provider-field registration

## packages/nsh/harness/Harness.tsx

```tsx
import { KeyProviderFieldFixture } from "./fixtures/key-provider-field";
  ["key-provider-field", KeyProviderFieldFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { KeyProviderFieldFixture } from "./key-provider-field";
  ["key-provider-field", KeyProviderFieldFixture],
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/sections/openchamber/KeyProviderField.tsx": {
      "module": "src/ui/key-provider-field.tsx",
      "exports": {
        "CompatibleKeyProviderField": "CompatibleKeyProviderField",
        "SttKeyProviderField": "SttKeyProviderField"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| CompatibleKeyProviderField, SttKeyProviderField | `components/sections/openchamber/KeyProviderField.tsx` → `src/ui/key-provider-field.tsx` | The chosen provider and the typed-key flags are `useConfigStore`'s through the state binding. The provider list and the key-provider functions arrive as props (see registration.md). The `Select` has no separator after "None" (the landed `Select` has none). The status line is a polite live region (NSH has no `status` role). |
```

## Lifted props

On both exported components:

- `keyProviders?: KeyProvidersState`: `hooks/useKeyProviders` (`providers`, `failed`, `settled`, `refresh`, `runtimeKey`). Absent: no providers, so the field draws nothing until a provider is chosen.
- `autoSelectedKeyProvider?`, `originOf?`, `approveKeyProvider?`, `markKeyProvidersStale?`: `lib/voice/keyProviders`. Absent: no automatic choice, no origin (so no approval line), and Approve does nothing.

## Needs from other units

- `settings-section`: `SettingsStackedField` and `SETTINGS_SELECT_ROW_TRIGGER_CLASS`, with `testID`.
- `jev-access-note`: `SettingsInlineLink`.
- `select`: a separator between options.

## React fixture

The reference page has no server, so React's provider fetch fails and both fields show the failed list. The OpenAI-compatible field has no typed key (load failed, Retry); the STT field has one (the typed key is used, the choice disabled). The flags are global store values, set once.
