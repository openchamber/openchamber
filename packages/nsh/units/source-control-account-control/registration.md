# source-control-account-control registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SourceControlAccountControlFixture } from "./fixtures/source-control-account-control";
  ["source-control-account-control", SourceControlAccountControlFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SourceControlAccountControlFixture } from "./source-control-account-control";
  ["source-control-account-control", SourceControlAccountControlFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sourceControl/SourceControlAccountControl.tsx": {
      "module": "src/ui/source-control-account-control.tsx",
      "exports": {
        "SourceControlAccountControl": "SourceControlAccountControl"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| SourceControlAccountControl | `components/sourceControl/SourceControlAccountControl.tsx` | `src/ui/source-control-account-control.tsx` | The auth entry, the provider descriptor and the account switch are lifted props (store, registry and runtime API are not shared). `title` becomes a row tooltip; the multi-account trigger also carries it as its accessibility label. `loading="lazy"` and `referrerPolicy` have no `Image` counterpart. A failed switch is not logged (no console in product code). |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `status` | `useSourceControlAuthEntry({ ...identity, directory: scope })?.status` of `stores/useSourceControlAuthStore` (scope: `directory` when `nodeIdOfLocation` names a node, `lib/locations/location`); absent: `null`, nothing drawn |
| `descriptor` | `useSourceControlProvider(identity.provider)` of `lib/source-control/providers/registry`; absent: `unknownProviderDescriptor(identity.provider)` (the registry's own fallback) |
| `onSwitchAccount` | `sourceControl.authActivate(identity, accountId, scope)` of `useRuntimeAPIs` followed by the store's `setStatus`; the control stays disabled until it settles |

## Needs from other units

- `provider-icon` (not written yet): imported as `ProviderIcon` with React's props `descriptor`, `variant`, `className`.
- `dropdown-menu`: `DropdownMenuLabel` takes no class, so React's `typography-ui-header font-semibold text-foreground` label style is not applied.
