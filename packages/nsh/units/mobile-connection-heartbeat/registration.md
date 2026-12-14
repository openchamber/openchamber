# Mobile connection heartbeat registration

## packages/nsh/harness/Harness.tsx

```
import { MobileConnectionHeartbeatFixture } from "./fixtures/mobile-connection-heartbeat";
  ["mobile-connection-heartbeat", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-lifecycle", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-pending", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-answered", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-unanswered", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-narrow", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-rtl", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-without-status", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-inactive", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-arabic", MobileConnectionHeartbeatFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { MobileConnectionHeartbeatFixture } from "./mobile-connection-heartbeat";
  ["mobile-connection-heartbeat", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-lifecycle", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-pending", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-answered", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-unanswered", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-narrow", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-rtl", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-without-status", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-inactive", MobileConnectionHeartbeatFixture],
  ["mobile-connection-heartbeat-arabic", MobileConnectionHeartbeatFixture],
```

## packages/nsh/ui-units.json

```
    "apps/MobileConnectionHeartbeat.tsx": {
      "module": "src/ui/mobile-connection-heartbeat.tsx",
      "exports": {
        "MobileConnectionHeartbeat": "MobileConnectionHeartbeat"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile connection heartbeat | `apps/MobileConnectionHeartbeat.tsx` | `src/ui/mobile-connection-heartbeat.tsx` uses the shared waveform and clock, native foreground lifecycle, masked canvas trace, and digit reels keyed by decimal place | The host supplies the scoped health probe. |
```

## Lifted props

- `active` overrides the native foreground lifecycle in place of `useAppActive`, `lib/platform.ts`, and `@capacitor/app`. Absent uses the native app's foreground state, including when visible without focus.
- `pingServer(signal)` supplies the result of the active host's `/health` read and the rounded milliseconds, or `null` on failure. Without a probe the component shows the idle trace. The component owns request timing, cancellation, and ignoring late answers.
- The native `clockStep` replaces `useClockBeat`; the trace from `apps/connectionHeartbeatTrace.ts` is shared unchanged. The native digit positions preserve the same keys counted from the right as React even when the number of digits changes.

## React test mapping

- `MobileConnectionHeartbeat.test.tsx`: the native lifecycle test backgrounds and resumes with an in-flight ping, checking the abort, absence of late output, stable work count while inactive, and fresh ping on resume. The React reference's matching fixture drives the real web visibility listener; the native behavior test also drives the platform lifecycle directly.
- The separate pending-timer cases assert that background and unmount leave no further health reads and no old accessible latency. The in-flight unmount case asserts abort and ignores a late answer. Timeout/retry and a failed read replacing an earlier success assert the final label or its absence.
- `connectionHeartbeatTrace.test.ts` tests the unchanged shared geometry. The native layout test requires real plot bounds and fill from React in both themes, and the fixtures share pending, inactive, no answer, answered, missing status, narrow, RTL and translated readouts.
- The component has no controls. Lifecycle fixture buttons drive responses, activity, and unmount only. Their keyboard and pointer paths replay against the actual heartbeat on both sides.
