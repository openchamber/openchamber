# header-context-usage registration

## packages/nsh/harness/Harness.tsx

```tsx
import { HeaderContextUsageFixture } from "./fixtures/header-context-usage";
```

```tsx
  ["header-context-usage", HeaderContextUsageFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { HeaderContextUsageFixture } from "./header-context-usage";
```

```ts
  ["header-context-usage", HeaderContextUsageFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/HeaderContextUsage.tsx": {
      "module": "src/ui/header-context-usage.tsx",
      "exports": {
        "HeaderContextUsage": "HeaderContextUsage"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

No icons.

## packages/nsh/DOCUMENTATION.md

```md
| Header context usage | `layout/HeaderContextUsage.tsx` | `src/ui/header-context-usage.tsx`: the header's context ring and percent (one decimal, capped at 999, "—" after a compaction) with the session's total cost, toned by usage, hidden without a session or reading or while the work status card shows the session section; a press opens the context surface of the directory, pressed while it shows; the tooltip with the context details | The session's reading (`useCurrentContextReading`), `useEffectiveDirectory`, `useSubagentCostRollup` and `resolveUsageTone` (`lib/quota`) are not shared: lifted props. `buttonClassName` is `buttonClass` (NSH classes); `React.memo` has no counterpart |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `reading?: { sessionId, fill, limit }` | `useCurrentContextReading()` of `components/layout/useCurrentContextReading.ts` |
| `directory?: string \| null` | `useEffectiveDirectory()` of `@/hooks/useEffectiveDirectory` |
| `totalCost?: number \| null` | `useSubagentCostRollup(sessionId).totalCost` of `components/chat/work-status/useSubagentCostRollup.ts` |
| `usageTone?: (percent) => "safe" \| "warn" \| "critical"` | `resolveUsageTone` of `@/lib/quota`; absent, React's thresholds (80 critical, 50 warn) |

## Needs from other units

- `context-rail-usage`: `ContextRing` with React's `percent`, `arcColor` (here a token color) and `class`; `ContextRailTooltipDetails` with `showCostBreakdown`.

## Fixture notes

React reads the current session's messages: its fixture seeds one session with an assistant message of 125,000 input tokens into the sync directory store and makes it current, with a session cost of $4.1593, so every state shows 62.5 % · $4.1593 in the warning tone on the default 200,000 limit; NSH gets the same reading and cost as props. The reading, the cost and the Work Status card are page-wide in React, so the other branches of React's tests (no cost, zero cost, compacted, no reading, no session, the card shown or its Session section hidden) are proven by the NSH behavior test through fixture parameters only.
