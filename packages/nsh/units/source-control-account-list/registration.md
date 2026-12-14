# source-control-account-list registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SourceControlAccountListFixture } from "./fixtures/source-control-account-list";
```

```tsx
  ["source-control-account-list", SourceControlAccountListFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SourceControlAccountListFixture } from "./source-control-account-list";
```

```ts
  ["source-control-account-list", SourceControlAccountListFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/SourceControlAccountList.tsx": {
      "module": "src/ui/source-control-account-list.tsx",
      "exports": {
        "SourceControlAccountList": "SourceControlAccountList"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Source control account list | `sections/openchamber/SourceControlAccountList.tsx` | `src/ui/source-control-account-list.tsx`: accounts grouped by provider, instance and user, the avatar or the provider's mark, name and username, one row per credential with its source, status, credential handle (only when two credentials share a source), the current mark (only with several credentials) and the owner's actions | `divide-y` is a top border on every row after the first (NSH has no `divide-*`); the avatar's `loading="lazy"` and `referrerPolicy` (NSH's image loads its URL itself) |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `providerDescriptor` (`(provider) => SourceControlProviderDescriptor`) | `useSourceControlProvider(provider)` (`@/lib/source-control/providers/registry`). Absent: `unknownProviderDescriptor(provider)` (the shared `providers/descriptor`), as React when the registry does not know the provider |

## Needs from other units

- `provider-icon`: `ProviderIcon` with `descriptor`, `variant` and a class.
