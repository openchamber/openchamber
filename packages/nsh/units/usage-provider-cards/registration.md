# usage-provider-cards registration

## packages/nsh/harness/Harness.tsx

```tsx
import { UsageProviderCardsFixture } from "./fixtures/usage-provider-cards";
  ["usage-provider-cards", UsageProviderCardsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { UsageProviderCardsFixture } from "./usage-provider-cards";
  ["usage-provider-cards", UsageProviderCardsFixture],
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/usage/UsageProviderCards.tsx": {
      "module": "src/ui/usage-provider-cards.tsx",
      "exports": {
        "UsageProviderCards": "UsageProviderCards"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| UsageProviderCards | `components/usage/UsageProviderCards.tsx` → `src/ui/usage-provider-cards.tsx` | The value and reset texts come from lifted `lib/quota` formatters (see registration.md). The minute ticker for relative resets is an NSH interval that runs only while resets show relative (React: `useMinuteTickerNow`). Value colors are theme classes for React's `var(--status-*)`. The account label's `title` is a tooltip. |
```

## Lifted props

- `resetDisplay?`: `stores/useQuotaStore` `resetDisplay`. Absent: absolute.
- `formatQuotaWindowValueLabel?`, `formatQuotaResetLabel?`, `formatQuotaResetRelative?`: `lib/quota` (not in shared-modules.json). Absent: the window's `valueLabel`, and its formatted reset text when it has no reset time.

## Needs from other units

- `quota-provider-logo`: `QuotaProviderLogo` (`providerId`, `className`).

## React fixture

Windows carry a `valueLabel` and no reset time, so React's formatters print the label and the formatted reset fallback, the same text the NSH fixture's formatters give.
