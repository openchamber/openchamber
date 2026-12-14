# source-control-provider-card registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SourceControlProviderCardFixture } from "./fixtures/source-control-provider-card";
  ["source-control-provider-card", SourceControlProviderCardFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SourceControlProviderCardFixture } from "./source-control-provider-card";
  ["source-control-provider-card", SourceControlProviderCardFixture],
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/sections/integrations/SourceControlProviderCard.tsx": {
      "module": "src/ui/source-control-provider-card.tsx",
      "exports": {
        "SourceControlProviderCard": "SourceControlProviderCard"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| SourceControlProviderCard | `components/sections/integrations/SourceControlProviderCard.tsx` → `src/ui/source-control-provider-card.tsx` | The source-control API is `getRegisteredRuntimeAPIs()` (shared); without one the card draws nothing, as React. The instances' `divide-y` is a top border on every instance after the first. The add-instance controls always stack (React puts them in a row from the `@xl` container width). Enter in the instance field applies it. The auth store and the provider-settings helpers come as props (see registration.md); without the helpers the card draws nothing. |
```

## Lifted props

- `identities?`, `authEntryOf?`, `refreshInstances?`: `stores/useSourceControlAuthStore` (`identities`, `entries[getSourceControlAuthKey(identity)]`, `refreshInstances(sourceControl)`). Absent: no identities and no status.
- `sourceControlProviderSettings?`: `components/sections/openchamber/sourceControlProviderSettings` (`providerSettingsCopy`, `hasUnknownSettingsField`, `needsInsecureHttpConfirmation`, `normalizeInstanceInput`), not in shared-modules.json (no runnable test, `units/shared-ts/report.md`). The fixture passes its own versions for the Acme descriptor.

## Needs from other units

- `integration-catalog-card`: `IntegrationCatalogCard` with React's props plus `testID`, its trigger as `${testID}-trigger`.
- `provider-icon`: `ProviderIcon` (`descriptor`, `variant`, `className`).
- `provider-instance-accounts`: `ProviderInstanceAccounts` (`descriptor`, `identity`, `sourceControl`, `onSaved`).
- `git-hub-com-account-section`: `GitHubComAccountSection` (written on `write/git-hub-com-account-section`).
- `settings-section`: `SettingsControlGroup`, `SettingsFieldRow` (`label`, `info`, `description`, plus `testID`), `SETTINGS_CONTROL_CLUSTER_CLASS`.

## React fixture

The fixture registers web runtime APIs whose source-control instance and status calls never settle, so the Acme card shows no instances and "Not connected"; `interactions.json` opens it and starts adding an instance. The NSH fixture registers NSH's runtime APIs (`bridgeRuntimeAPIs`).
