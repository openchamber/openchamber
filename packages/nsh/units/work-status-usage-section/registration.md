# work-status-usage-section registration

Each state is its own fixture unit (one `WorkStatusUsageSectionFixture` under every state id): the React section reads the quota store's one scope for its machine, so each page seeds that scope with its state.

## packages/nsh/harness/Harness.tsx

```
import { WorkStatusUsageSectionFixture } from "./fixtures/work-status-usage-section";
  ["work-status-usage-section", WorkStatusUsageSectionFixture],
  ["work-status-usage-section-stale", WorkStatusUsageSectionFixture],
  ["work-status-usage-section-empty", WorkStatusUsageSectionFixture],
  ["work-status-usage-section-long", WorkStatusUsageSectionFixture],
  ["work-status-usage-section-narrow", WorkStatusUsageSectionFixture],
  ["work-status-usage-section-rtl", WorkStatusUsageSectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { WorkStatusUsageSectionFixture } from "./work-status-usage-section";
  ["work-status-usage-section", WorkStatusUsageSectionFixture],
  ["work-status-usage-section-stale", WorkStatusUsageSectionFixture],
  ["work-status-usage-section-empty", WorkStatusUsageSectionFixture],
  ["work-status-usage-section-long", WorkStatusUsageSectionFixture],
  ["work-status-usage-section-narrow", WorkStatusUsageSectionFixture],
  ["work-status-usage-section-rtl", WorkStatusUsageSectionFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "group",
  "timer",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_group from "./group.svg";
import icon_timer from "./timer.svg";
  "group": icon_group,
  "timer": icon_timer,
```

## packages/nsh/ui-units.json

```json
    "components/chat/work-status/WorkStatusUsageSection.tsx": {
      "module": "src/ui/work-status-usage-section.tsx",
      "exports": {
        "WorkStatusUsageSection": "WorkStatusUsageSection"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Work status usage section | `chat/work-status/WorkStatusUsageSection.tsx`, `usageHeadline.ts`, `limitResetPlacement.ts`, `usageValueTone.ts` (shared) | `src/ui/work-status-usage-section.tsx` on `work-status-primitives`, `quota-provider-logo`, `usage-gift-reset-button`, `usage-limit-reset-button`: the collapsible section with the headline (or "last known"), refresh and accounts toggle, a foldable row per provider (fold state in the UI store) with its account and source hint or its status, limit rows with reset time, value tone and reset buttons, the per-account view with stale, expired (reconnect), missing and cooldown rows | The quota data, formatting and actions come from modules that are not admitted (`useQuotaStore`, `usageGroups`, `lib/quota`, `useWorkStatusAccounts`, `useLimitResets`, enterprise policy, `presenceContext`, settings navigation): one lifted `usage` prop. `useUIStore` and `useConfigStore` are read through the state binding. Provider logos are not preloaded (`preloadProviderLogos`). The minute ticker is the time of the render. Dates format through `src/lib/i18n/intl`. Fixture note: the states show provider status rows; rows with windows need `lib/quota` formatting, which the NSH fixture cannot import |
```

## Lifted props

- `usage?: WorkStatusUsage` — everything the section reads besides the UI and config stores: `useUsageProviderGroups`, `useQuotaStore` / `useQuotaScope` / `useQuotaDropdownProviderIds` / `useQuotaProviders` / `useQuotaAutoRefresh` (`stores/useQuotaStore`), `nodeIdOfLocation` (`lib/locations/location`), `useIsVSCodeRuntime`, `useHasSeveralReadableAccounts` / `useWorkStatusAccounts` / `useQuotaRetryElapsed`, `useLimitResets`, `useEnterpriseMode`, `useReportWorkStatusPresence`, the settings navigation of `openProviderAccounts`, and the `lib/quota` formatters with `usageRows`. Absent: the section draws nothing.

## Needs from other units

React's names and props, `className` as `class`:

- `work-status-primitives` (W4): `WorkStatusRow` (`leading`, `label`, `tooltip`, `onClick`, `expanded`, `value`, `muted`, `ariaLabel`, `class`, `testID`), `WorkStatusCollapsibleSection` (`id`, `title`, `icon`, `summary`, `titleAction`, children, `testID`), `WorkStatusValue` (`tone`, children). `controlsId` is not passed (NSH has no element ids).
- `quota-provider-logo`: `QuotaProviderLogo` (`providerId`, `class`, `tint`).
- `usage-gift-reset-button`: `UsageGiftResetButton` (`window`, `providerId`, `machine`).
- `usage-limit-reset-button`: `UsageLimitResetButton` (`provider`, `reset`, `account`, `machine`, `onSettled`).
