## packages/nsh/harness/Harness.tsx

```tsx
import { SessionActivityDurationFixture } from "./fixtures/session-activity-duration";
  ["session-activity-duration", SessionActivityDurationFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionActivityDurationFixture } from "./session-activity-duration";
  ["session-activity-duration", SessionActivityDurationFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/SessionActivityDuration.tsx": {
      "module": "src/ui/session-activity-duration.tsx",
      "exports": {
        "SessionActivityDuration": "SessionActivityDuration"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Session activity duration | `session/SessionActivityDuration.tsx` | `src/ui/session-activity-duration.tsx`: running and finished duration labels on the shared clock | The caller supplies the timing selectors' results. NSH shows the browser's `title` text in a native tooltip; Chromium does not expose its system tooltip in page captures. |
```

## Lifted props

| Prop | React selector | When absent |
|---|---|---|
| `startedAt?: number` | `useSessionActivityStartedAt(sessionId)`, `@/sync/session-activity-timing` | A running session shows no readout. |
| `settledMs?: number` | `useSessionFinishedTurnDurationMs(sessionId)`, `@/sync/session-turn-duration` | A finished session shows no readout. Pass the selector's final result, which prefers a valid recorded duration over the locally measured duration. |

The port replaces `@/hooks/useDurationTicker` with NSH's shared clock. The hover interactions use the browser's real `title` and the native tooltip. The headless behavior test checks the tooltip text because the browser's popup is outside the document.
