# usage-card: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { UsageCardFixture } from "./fixtures/usage-card";
```

```tsx
  ["usage-card", UsageCardFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { UsageCardFixture } from "./usage-card";
```

```ts
  ["usage-card", UsageCardFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/usage/UsageCard.tsx": {
      "module": "src/ui/usage-card.tsx",
      "exports": {
        "UsageCard": "UsageCard"
      }
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| usage-card | `components/sections/usage/UsageCard.tsx` | `src/ui/usage-card.tsx` | The quota store's display options and `lib/quota`'s formatters are lifted (below); the layout, captions, the balance-only case without a bar and the minute ticker for relative resets (an NSH timer instead of `useMinuteTickerNow`) are as React has them. The time-format preference reaches the lifted `resetLabel` through the caller. |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `displayMode` | `useQuotaStore` `displayMode` (`stores/useQuotaStore.ts`) | `usage` |
| `resetDisplay` | `useQuotaStore` `resetDisplay` (same) | `absolute` (no ticker) |
| `format.valueLabel` | `formatQuotaWindowValueLabel(window, percent, t, mode)` (`lib/quota/utils.ts`) | empty |
| `format.resetLabel` | `formatQuotaResetLabel(resetAt, fallback, timeFormatPreference, providerId)` with `useUIStore` `timeFormatPreference` (same) | empty: no reset line |
| `format.resetDuration` | `formatQuotaResetDuration(resetAt, { now })` (same) | no relative duration |
| `format.windowLabel` | `formatWindowLabel(title)` (same) | the title as given |

## Needs from other units

- Not written yet, used with React's names and props (`className` as `class`): `usage-progress-bar` (`UsageProgressBar`), `usage-gift-reset-button` (`UsageGiftResetButton`).
