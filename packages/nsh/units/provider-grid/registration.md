# provider-grid registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProviderGridFixture } from "./fixtures/provider-grid";
  ["provider-grid", ProviderGridFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProviderGridFixture } from "./provider-grid";
  ["provider-grid", ProviderGridFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/providers/ProviderGrid.tsx": {
      "module": "src/ui/provider-grid.tsx",
      "exports": {
        "ProviderGrid": "ProviderGrid"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ProviderGrid | `components/sections/providers/ProviderGrid.tsx` → `src/ui/provider-grid.tsx` | The runtime supplies provider policy, credential status and project source metadata. NSH measures the grid's content width to apply the same breakpoints. Browser-only `data-settings-search-highlight` is replaced by revealing the requested row through its native ref. |
```

## Lifted props

- `details.blocked` and `details.restricted`: `useProviderPolicyConfig` and `listBlockedProviders`. `projectProviderIds` contains the IDs proven to have a project provider source by the runtime's provider source read. `statuses` supplies the result of `getProviderCardStatus` for each provider, without passing credentials to this component. Missing or stale metadata draws no supplemental rows, provider pills, or project chips. The runtime supplies fresh details keyed by the current directory and runtime.
- `enterprise` holds the policy visibility state from `useEnterprisePolicyStore`. `machineLock` stands for `MachineCredentialLock`. Policy enforcement stays at the runtime's mutation boundary. This unit does not send provider requests.
- `classificationStatus` is the visible classification card state computed from `useClassificationStore`. An absent value leaves the card hidden, as when classification is unavailable.
- `compareProviderNames` supplies the host's base-sensitivity locale comparison when needed. The fallback folds case and accents and compares the resulting strings.
- `openPolicyDocs` takes the place of `lib/url.openExternalUrl`; without it, the safe documentation URL opens through the native URL capability.

## Needs from other units

`settings-page-layout`, `settings-cards`, `settings-project-selector`, `settings-section`, and `jev-access-note` supply the normal Settings components. The toolbar needs to forward a search `testID` to its text field; cards and page roots need their own IDs. These components own focus and Enter/Space activation. Disabled enable controls expose the reason as a tooltip and never invoke their action.
