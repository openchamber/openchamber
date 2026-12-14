# usage-history-section registration

## packages/nsh/harness/Harness.tsx

```tsx
import { UsageHistorySectionFixture } from "./fixtures/usage-history-section";
```

```tsx
  ["usage-history-section", UsageHistorySectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { UsageHistorySectionFixture } from "./usage-history-section";
```

```ts
  ["usage-history-section", UsageHistorySectionFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/usage/UsageHistorySection.tsx": {
      "module": "src/ui/usage-history-section.tsx",
      "exports": {
        "UsageHistorySection": "UsageHistorySection"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Usage history section | `views/usage/UsageHistorySection.tsx` | `src/ui/usage-history-section.tsx`: `UsageHistorySection` on the shared `usageHistoryModel`, `usageStatsModel` and `modelDisplay`, grouped by provider, model or project (the chip group), the totals row, the stacked bar chart with its axis, hover and keyboard (Left/Right/Home/End) tooltip, the group list with logos, provider names and estimate/unpriced hints, and the empty, first-sync, syncing, failed and saved lines | The store and hook reads are props (`units/usage-history-section/registration.md`); `formats` is structural (`format()` per formatter) so the NSH `src/lib/i18n/intl` formatters fit; axis labels and grid lines are placed in points from the 128 pt chart height instead of CSS percentages and transforms; the failed line's browser `title`. The fixture shows one history entry (the store is a singleton in React), so the syncing, failed and first-sync lines are not in the React comparison |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `entry` (`{ history, syncing, error }`) | `useUsageHistoryStore((state) => state.entry)` (`components/views/usage/usageHistoryStore.ts`). Absent: no history, not syncing |
| `opencodeProjectID` | `useOpenCodeProjectID(project?.path ?? null)` (`@/hooks/useOpenCodeProjectID`). Absent: null, so the project's own id keys it |
| `modelCost` (`(providerID, modelID) => cost`) | `resolveModelMetadata(modelsMetadata, providers, providerID, modelID)?.cost` (`@/stores/config/metadata`). Absent: no own price, the catalog's `modelsMetadata` (read from `useConfigStore`) still prices |
| `formatSavedTime` (`(timestamp) => string`) | `formatTimeForPreference` / `formatDateTimeForPreference` with `useUIStore`'s `timeFormatPreference` (`@/lib/timeFormat`). Absent: the locale's clock through `src/lib/i18n/intl` |

## Needs from other units

- `settings-section`: `SettingsChipGroup` with React's props (`value`, `onChange`, `aria-label`, `options`).
