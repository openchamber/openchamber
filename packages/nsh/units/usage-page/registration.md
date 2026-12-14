# usage-page registration

## packages/nsh/harness/Harness.tsx

```tsx
import { UsagePageFixture } from "./fixtures/usage-page";
  ["usage-page", UsagePageFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { UsagePageFixture } from "./usage-page";
  ["usage-page", UsagePageFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/usage/UsagePage.tsx": {
      "module": "src/ui/usage-page.tsx",
      "exports": {
        "UsagePage": "UsagePage"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| UsagePage | `components/sections/usage/UsagePage.tsx` → `src/ui/usage-page.tsx` | The host supplies the selected machine and scoped quotas, owns automatic refresh, and persists dropdown and per-model choices. |
```

## Lifted props

- `usageMachine` is the result of `useUsageMachine`. The host owns `useQuotaAutoRefresh` for the active machine and `onRetryMachine` performs `retryMachine` followed by `ensureLoadedForRuntime` with `{ refresh: true, allProviders: true, machine }`.
- `scope`, `providers`, `selectedProviderId`, `dropdownProviderIds`, and `selectedModels` are the scoped and global values from `useQuotaStore` and its scope selectors. The selection, dropdown, model and default callbacks forward to the corresponding store actions.
- `persistSettings` applies the `updateDesktopSettings` patch; `timeFormatPreference` comes from `useUIStore`. `onClaudeSignedIn` refreshes the local Claude quota.
- `SettingsSection`, `SettingsCheckboxRow`, `UsageCard`, and `ConsoleBudgetsSection` expose fixture test IDs on section/card roots and the actual checkbox. The credential and sign-in components own their separate network and focus behavior.

## Fixture states

Both harnesses switch the real Usage page through the same scenario controls. The React page has one global quota selection and one global machine selection, so each control installs that scenario into those stores before mounting the page; the fixture never renders substitute quota rows.
