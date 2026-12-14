# Context rail usage

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ContextRingFixture } from "./fixtures/context-rail-usage";
  ["context-rail-usage", ContextRingFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { ContextRingFixture } from "./context-rail-usage";
  ["context-rail-usage", ContextRingFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/layout/ContextRailUsage.tsx": {
      "module": "src/ui/context-rail-usage.tsx",
      "exports": {
        "ContextRing": "ContextRing",
        "ContextRailTooltipDetails": "ContextRailTooltipDetails"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Context rail usage | `layout/ContextRailUsage.tsx` | `src/ui/context-rail-usage.tsx`: decorative ring and tooltip details | The host supplies readings and costs. Canvas takes the surrounding text color as `currentColor`, defaulting to the foreground token. The header owns the trigger and its tests. |
```

## Lifted props

| Prop | React source | Default |
|---|---|---|
| `contextReading` | `components/layout/useCurrentContextReading.ts` | No selected session or reading. The caller supplies the resolved limit, including the hook's fallback. |
| `costRollup` | `components/chat/work-status/useSubagentCostRollup.ts` | No known total, so no cost rows. |
| `currentColor` | The surrounding CSS text color used by `ContextRing`'s SVG | The `foreground` token. Pass the surrounding control's text color if it differs. |

`lib/money.ts` uses the existing NSH formatter in `src/lib/money.ts`.

## Needs from other units

None. Both exports are passive. Hover, focus, click, and tooltip dismissal belong to the component that wraps them.

The tooltip assertions cover the cost breakdown, zero or unknown cost, ordinary rail formatting, missing usage, and compaction from `HeaderContextUsage.test.tsx`. The chip text and Work Status visibility assertions belong to the header unit. The reference seeds an unrelated session and a zero-cost child for the own-only breakdown.
