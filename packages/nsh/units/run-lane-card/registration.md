# run-lane-card: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { RunLaneCardFixture } from "./fixtures/run-lane-card";
```

```tsx
  ["run-lane-card", RunLaneCardFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { RunLaneCardFixture } from "./run-lane-card";
```

```ts
  ["run-lane-card", RunLaneCardFixture],
```

### packages/nsh/ui-units.json

```json
    "components/multirun/RunLaneCard.tsx": {
      "module": "src/ui/run-lane-card.tsx",
      "exports": {
        "RunLaneCard": "RunLaneCard"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "arrow-left-right",
  "inbox-archive",
  "time",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_left_right from "./arrow-left-right.svg";
import icon_inbox_archive from "./inbox-archive.svg";
import icon_time from "./time.svg";
```

```ts
  "arrow-left-right": icon_arrow_left_right,
  "inbox-archive": icon_inbox_archive,
  "time": icon_time,
```

The SVG files for these names under `src/ui/icons/` are committed.

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| run-lane-card | `components/multirun/RunLaneCard.tsx` | `src/ui/run-lane-card.tsx` | Props only; the goal mark reads the admitted `getSessionGoal` and `sessionGoalMarkLabelKey`, its color is a token class for `sessionGoalStatusColor`. The running duration ticks every second with an NSH timer. Cost is the intl port's `NumberFormat(undefined, USD)` (the global `Intl` is not used). As a fuse source the card is a focusable `checkbox` with `accessibilityState.checked` whose press toggles; Enter and Space are the platform's press on a focusable view. `col-span-full` on the fusion card is `w-full` (the caller lays the grid out); a run card has `grow`, because React's grid stretches the cards of a row to the tallest one and the caller's cell here is a column; `color-mix(primary-base 35%)` is `border-primary-base/35`. Not ported: `whitespace-pre-line break-words` (NSH text keeps line breaks and breaks long words already), `cursor-*`. |
```

## Lifted props

None.

## Needs from other units

- Not written yet, used with React's names and props: `lane-status-icon` (`LaneStatusIcon`), `session-activity-indicator` (`SessionActivityIndicator`).
