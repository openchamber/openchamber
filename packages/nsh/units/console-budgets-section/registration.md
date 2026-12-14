# console-budgets-section registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ConsoleBudgetsSectionFixture } from "./fixtures/console-budgets-section";
```

```tsx
  ["console-budgets-section", ConsoleBudgetsSectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ConsoleBudgetsSectionFixture } from "./console-budgets-section";
```

```ts
  ["console-budgets-section", ConsoleBudgetsSectionFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/usage/ConsoleBudgetsSection.tsx": {
      "module": "src/ui/console-budgets-section.tsx",
      "exports": {
        "ConsoleBudgetsSection": "ConsoleBudgetsSection"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ConsoleBudgetsSection | `components/sections/usage/ConsoleBudgetsSection.tsx` | `src/ui/console-budgets-section.tsx`: the console budgets section: the workspace as its description, and per budget its kind (all, vendors with an optional price floor, price, up to two model names and a count, each model), who shares it, the amount left or "reached" in the error color, the progress bar (used or remaining), the reset time (absolute, or relative per minute) and the spend of the limit | Amounts and vendor lists use `src/lib/i18n/intl` (USD currency, conjunction list). The quota display settings and the reset formatting (`lib/quota`, which reads the time format preference) are lifted props; without the formatters no reset line is shown. The relative reset refreshes every second through `clockStep` (React's ticker refreshes every minute; the text changes only once a minute either way). The row dividers are a top border on every row after the first (`divide-y`) |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `quotaDisplay?: { displayMode, resetDisplay }` (default usage, absolute) | `useQuotaStore.displayMode`, `useQuotaStore.resetDisplay` (`stores/useQuotaStore`) |
| `formatResetLabel?: (resetsAt) => string \| null` | `formatQuotaResetLabel(resetsAt, null, timeFormatPreference)` (`lib/quota`, with the user's time format preference) |
| `formatResetDuration?: (resetsAt, now) => string \| null` | `formatQuotaResetDuration(resetsAt, { now })` (`lib/quota`) with `useMinuteTickerNow` (`hooks/useDurationTicker`) |

## Needs from other units

- `settings-section` (not written yet): `SettingsSection` with `title`, `description` as an element, children and `testID`.
- `usage-progress-bar` (not written yet): `UsageProgressBar` with `percent`, `tonePercent` and `class` for React's `className`.
