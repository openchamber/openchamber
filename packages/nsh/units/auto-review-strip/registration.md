# AutoReviewStrip registration

## packages/nsh/harness/Harness.tsx

```tsx
import { AutoReviewStripFixture } from "./fixtures/auto-review-strip";
  ["auto-review-strip", AutoReviewStripFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AutoReviewStripFixture } from "./auto-review-strip";
  ["auto-review-strip", AutoReviewStripFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/AutoReviewStrip.tsx": {
      "module": "src/ui/auto-review-strip.tsx",
      "exports": {
        "AutoReviewStrip": "AutoReviewStrip"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "stop",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_stop from "./stop.svg";
  "stop": icon_stop,
```

## packages/nsh/DOCUMENTATION.md

```md
| AutoReviewStrip | `packages/ui/src/components/chat/AutoReviewStrip.tsx` | `src/ui/auto-review-strip.tsx` | The host supplies the selected run and removal action. NSH uses a polite live region for `role="status"`, native keyboard focus for presses, and native tooltips for the actions and error title. |
```

## Lifted props

- `run` is the run selected by `selectAutoReviewRun` from `@/stores/useAutoReviewStore` using the active column selection from `@/components/chat/chatColumnSession`. The host supplies a run for that selection. With no run, the strip renders nothing.
- `removeRun` is the action from `@/stores/useAutoReviewStore`. The host handles stopping, dismissing, and updating the selected run. The strip handles a rejected removal with the translated error toast.

## Needs from other units

- `Button` does not expose a tooltip anchor, a disclosure's expanded state or its controls relationship. The strip uses NSH pressable views with `TooltipContent` and `accessibilityControls` on the disclosure. NSH has no mouse-down default-prevention hook to retain composer focus the way React does.
