# activity-chart registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ActivityChartFixture } from "./fixtures/activity-chart";
```

```tsx
  ["activity-chart", ActivityChartFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ActivityChartFixture } from "./activity-chart";
```

```ts
  ["activity-chart", ActivityChartFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/usage/ActivityChart.tsx": {
      "module": "src/ui/activity-chart.tsx",
      "exports": {
        "ActivityChart": "ActivityChart"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Activity chart | `views/usage/ActivityChart.tsx` | `src/ui/activity-chart.tsx`: `ActivityChart` on the shared `usageStatsModel` (daily or weekly bars, the axis), steps or tokens (the chip group), the hover and keyboard (Left/Right/Home/End) tooltip with the token breakdown, loading and failed token bars, the progress line and the partial-failure line with Retry | The token buckets are the `activityTokens` prop (`useActivityTokens` reads the usage stats store and fetches); `formats` is structural so the NSH `src/lib/i18n/intl` formatters fit; axis labels and grid lines are placed in points from the 128 pt chart height instead of CSS percentages and transforms; the partial line's browser `title`. The React fixture shows steps only (its tokens come from a server); the token states are in the NSH fixture under `host.params.tokens` and held by the behavior test |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `activityTokens` (`(buckets, projectDirectory, timeZone, enabled) => { entries, loaded, failed, total, loading, error, retry }`) | `useActivityTokens(buckets, projectDirectory, timeZone, metric === 'tokens')` (`@/hooks/useActivityTokens`, on `usageStatsStore`). Absent: no token entries, nothing loading, so the token bars stay in their loading tone |

## Needs from other units

- `settings-section`: `SettingsChipGroup` with React's props (`value`, `onChange`, `aria-label`, `options`).
