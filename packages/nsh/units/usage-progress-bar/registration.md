# packages/nsh/harness/Harness.tsx

```tsx
import { UsageProgressBarFixture } from "./fixtures/usage-progress-bar";
  ["usage-progress-bar", UsageProgressBarFixture],
```

# packages/nsh/reference/react/fixtures/index.ts

```ts
import { UsageProgressBarFixture } from "./usage-progress-bar";
  ["usage-progress-bar", UsageProgressBarFixture],
```

# packages/nsh/ui-units.json

```json
    "components/sections/usage/UsageProgressBar.tsx": {
      "module": "src/ui/usage-progress-bar.tsx",
      "exports": {
        "UsageProgressBar": "UsageProgressBar"
      }
    },
```

# packages/nsh/DOCUMENTATION.md

```md
| Usage progress bar | `packages/ui/src/components/sections/usage/UsageProgressBar.tsx` | `src/ui/usage-progress-bar.tsx`: a read-only, unnamed progressbar, with separate inputs for width and quota tone | No text or interaction paths in React. The quota barrel is not admitted to NSH; its numeric and tone results can be passed as props. |
```

## Lifted props

| Prop | React module and value |
|---|---|
| `clampedPercent` | `@/lib/quota`: `clampPercent(percent)`. `null` displays as zero. If omitted, the bar derives the same value from `percent`. |
| `usageTone` | `@/lib/quota`: `resolveUsageTone(tonePercent ?? percent)`. If omitted, the bar uses the raw percentage and the same thresholds. |

The NSH `class` alias accepts the same track classes as `className`. The native class list replaces React's `@/lib/utils` `cn` call.

## Behavior and fixtures

The progressbar has no accessible name or keyboard stop and does not respond to pointer input. It has no text, so the fixtures add no captions to translate or wrap. The null state is an empty track with value zero. React has no loading, error, or disabled branch here.

There is no colocated React test for this module. The 42% case checks the painted width for the value used in `UsageCard.test.tsx`. The native test API reports the role and name, but does not expose the numeric accessibility range. The card owns the caption and the decision to omit the bar.
