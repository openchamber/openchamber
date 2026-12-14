# pr-checks-value registration

### packages/nsh/harness/Harness.tsx

```tsx
import { PrChecksValueFixture } from "./fixtures/pr-checks-value";
```

```tsx
  ["pr-checks-value", PrChecksValueFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { PrChecksValueFixture } from "./pr-checks-value";
```

```ts
  ["pr-checks-value", PrChecksValueFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/work-status/PrChecksValue.tsx": {
      "module": "src/ui/pr-checks-value.tsx",
      "exports": {
        "PrChecksValue": "PrChecksValue"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| PR checks value | `chat/work-status/PrChecksValue.tsx` | `src/ui/pr-checks-value.tsx`: a 6-point dot in the colour `prChecksDotColor` (admitted) names (failure over running over passed, as the `bg-status-*` token) that dims to 40 % every other second while a check runs (`waitingBlink`, steady with reduced motion), then `passed/total` through `WorkStatusValue` | `data-pr-checks-dot` (a test id on the dot instead). `PrChecksValue.test.tsx` is ported: the text, the dot colour per case; its `prChecksTooltip` check belongs to the parent row's tooltip and to `prChecks.ts` |
```

## Lifted props

None. `hooks/useDurationTicker.ts` `useWaitingBlink` is NSH's `waitingBlink` from `src/ui/clock.ts`, on the same shared clock.

## Needs from other units

- work-status-primitives: `WorkStatusValue` taking `testID` and a string child.
