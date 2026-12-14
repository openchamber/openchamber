# provider-instance-accounts registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProviderInstanceAccountsFixture } from "./fixtures/provider-instance-accounts";
```

```tsx
  ["provider-instance-accounts", ProviderInstanceAccountsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProviderInstanceAccountsFixture } from "./provider-instance-accounts";
```

```ts
  ["provider-instance-accounts", ProviderInstanceAccountsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/ProviderInstanceAccounts.tsx": {
      "module": "src/ui/provider-instance-accounts.tsx",
      "exports": {
        "ProviderInstanceAccounts": "ProviderInstanceAccounts"
      }
    },
```

## packages/nsh/src/ui/icons/names.json, packages/nsh/src/ui/icons/index.ts

None.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| ProviderInstanceAccounts | `packages/ui/src/components/sections/openchamber/ProviderInstanceAccounts.tsx` | `src/ui/provider-instance-accounts.tsx` | `sourceControl` is typed as the nine methods the component calls (`ProviderAccountsAPI`), which a full `SourceControlAPI` satisfies. The `@xl:` container breakpoints (field and button side by side) are not ported: the fields stack at every width. `Input`'s `type="password"`, `autoComplete`, `autoCapitalize` and `spellCheck` have no NSH counterpart, so the token field shows its text. `space-y-3 py-4 first:pt-0 last:pb-0` is `gap-3 py-4`; the first and last instance padding belongs to the list that stacks them. The `title` of the instance name is not ported. Links open through NSH `openUrl` when `openExternalUrl` is absent. The module has no React tests of its own. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `providerSettings` | `providerSettingsCopy`, `asksForUsername`, `tokenCreationUrl` (`components/sections/openchamber/sourceControlProviderSettings.ts`, not admitted); the copy is texts, not keys, since NSH's `t` is typed per key | only the instance name and the checking status show |
| `authEntry` | `useSourceControlAuthEntry(identity)` (`stores/useSourceControlAuthStore.ts`, not admitted) | no status: no accounts |
| `identities` | `useSourceControlAuthStore((state) => state.identities)` | `[]`: no aliases field |
| `identitiesError` | `useSourceControlAuthStore.getState().identitiesError` | `null` |
| `refreshInstances`, `refreshStatus`, `setStatus` | the store's actions | resolve with nothing, do nothing |
| `providerLabel` | `useSourceControlProvider(id).label` (`lib/source-control/providers/registry.ts`, not admitted) | the provider id |
| `openExternalUrl` | `openExternalUrl` (`lib/url.ts`, not admitted) | NSH `openUrl` |

## Fixture

Each frame is its own identity, so React's store keeps an entry per frame: a token provider asking for a username, a connected instance with an OAuth account in use, a token account that needs authentication, the CLI, an SSH URL and aliases, a provider offering device and token (the method chips), and an unreachable one with a retry, plus a narrow and a right-to-left frame. Both fixtures share `fakeProviderAccountsApi` from the states file. The React fixture puts every identity in the store's `identities`, as the NSH fixture passes them.

## Needs from other units

- `settings-section`: `SettingsFieldRow` (`label`, `info`, `description` as text or a node), `SettingsChipGroup` (with `testID`), `SETTINGS_CONTROL_CLUSTER_CLASS`, `SETTINGS_FIELDS_STACK_CLASS`.
- `source-control-account-list`: `SourceControlAccountList` with React's props.
- `device-flow-code`: `DeviceFlowCode` with React's props.
- `input`: a secure (password) mode for the token field.
