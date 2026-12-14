# lead-track-row registration

### packages/nsh/harness/Harness.tsx

```tsx
import { LeadTrackRowFixture } from "./fixtures/lead-track-row";
  ["lead-track-row", LeadTrackRowFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { LeadTrackRowFixture } from "./lead-track-row";
  ["lead-track-row", LeadTrackRowFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/column/LeadTrackRow.tsx": {
      "module": "src/ui/lead-track-row.tsx",
      "exports": {
        "LeadTrackRow": "LeadTrackRow"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "timer",
```

### packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; `src/ui/icons/timer.svg` is committed.

```ts
import icon_timer from "./timer.svg";
  "timer": icon_timer,
```

### packages/nsh/DOCUMENTATION.md

```md
| Lead track row | `chat/column/LeadTrackRow.tsx` | `src/ui/lead-track-row.tsx`: a lead's track as a list row: the mark by the child's state (pending request badges, the activity indicator, timer, lead, failed, done), the title and line without backticks, the state text (working with its duration, waiting for what and for how long of how many minutes), a button opening the child session when there is one | The working mark's activity (`useSessionTurnActivity`) is the host's: lifted `turnActivity`; `data-lead-track*` attributes have no counterpart; `dir="auto"` text follows NSH's first strong character |
```

## Lifted props

- `turnActivity?: (sessionId) => activity | null` stands for `useSessionTurnActivity` (`sync/global-session-status.ts`). Absent: `running`, React's fallback.

## Needs from other units

- `session-activity-indicator` (`SessionActivityIndicator`, `state`), `session-activity-duration` (`SessionActivityDuration`, `sessionId`, `running`, `className`), `session-row-marks` (`PendingRequestBadges`, `hasPermission`, `hasForm`).

## Fix pass

The React fixture tags each row's button `<id>-open`, as the NSH unit names its pressable row, so the hover and focus interactions and the open press reach both sides. A state for a track asking through a form (`asksYou` with `form` and no `permission`) was added.
