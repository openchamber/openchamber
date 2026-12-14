# usage-stats-view registration

## packages/nsh/harness/Harness.tsx

```tsx
import { UsageStatsViewFixture } from "./fixtures/usage-stats-view";
```

```tsx
  ["usage-stats-view", UsageStatsViewFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { UsageStatsViewFixture } from "./usage-stats-view";
```

```ts
  ["usage-stats-view", UsageStatsViewFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/usage/UsageStatsView.tsx": {
      "module": "src/ui/usage-stats-view.tsx",
      "exports": {
        "UsageStatsView": "UsageStatsView"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Usage stats view | `views/usage/UsageStatsView.tsx` | `src/ui/usage-stats-view.tsx`: the range chips with the custom range popover (two date pickers, the end-before-start note, Apply), the project scope select, the updated line and refresh, the loading, failed and empty states, and the report: stat tiles, `ActivityChart`, `UsageHistorySection`, token composition, efficiency tiles, models compared by tokens, cost or steps, and tools (load on request, totals and per-tool rows) on the shared `usageStatsModel` and `modelDisplay` | The stores and hooks it reads are props (`units/usage-stats-view/registration.md`); the custom chip's range label joins two formatted days (`Intl.DateTimeFormat.formatRange` has no NSH table); browser `title`s on tiles, tool names and model names; the popover's field ids and `aria-labelledby` (the pickers take an `ariaLabel`) |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `projects` | `useProjectsInSidebarOrder(useProjectsStore(projects))` (`components/session/sidebar/list/useProjectsInSidebarOrder`). Absent: none |
| `range`, `lastCustom`, `onChoosePreset`, `onApplyCustom` | `useUsageRangeStore` (`components/views/usage/usageStatsStore.ts`). Absent: 30 days |
| `entry` (`(projectDirectory) => UsageStatsEntry`), `onRefresh` | `useUsageStats`: `selectUsageStatsEntry`, `load`, `useTodayRollover` of `usageStatsStore` |
| `tools` (`(projectDirectory) => { entry, load }`) | `selectUsageToolsEntry`, `toolsRequested`, `loadTools` of `usageStatsStore` |
| `historyAvailable`, `onRefreshHistory` | `!isVSCodeRuntime()` (`@/lib/desktop`) and `useUsageHistoryOnOpen` (`@/hooks/useUsageHistoryOnOpen`). Absent: available |
| `history`, `activityTokens` | passed to `UsageHistorySection` and `ActivityChart` (their own lifted props) |
| `formatUpdatedAt` | `formatTimeForPreference` / `formatDateTimeForPreference` with `useUIStore`'s `timeFormatPreference` (`@/lib/timeFormat`). Absent: the locale's clock |

## Needs from other units

- `settings-section`: `SettingsChipGroup` with React's props and children (the custom range chip sits inside the group).
- `activity-chart`, `usage-history-section`: written on their own branches (`write/activity-chart`, `write/usage-history-section`).

## Fixture

React's view reads one range store and one stats store for the whole page, so the React fixture cannot draw two report states side by side. Both fixtures draw one view under a row of scenario buttons (`usage-fixture-<scenario>`, the list in `usageStatsViewScenarios`); a press sets the stores in the React fixture and the props in the NSH fixture to the same `usageStatsViewScenario(...)`. `interactions.json` reaches each scenario from `usage-view` with one press: loading, failed load, empty range, today, the updated line, a failed refresh, tool rows, tools loading, a failed tools load, no models. The React fixture tags the parts by their roles, classes and section titles with the NSH test ids. The default range of the unit is 30 days, as `useUsageRangeStore` starts.
