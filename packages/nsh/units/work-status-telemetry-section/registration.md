# work-status-telemetry-section registration

## packages/nsh/harness/Harness.tsx

```tsx
import { WorkStatusTelemetrySectionFixture, WorkStatusTelemetrySectionLiveFixture, WorkStatusTelemetrySectionRtlFixture } from "./fixtures/work-status-telemetry-section";
```

```tsx
  ["work-status-telemetry-section", WorkStatusTelemetrySectionFixture],
  ["work-status-telemetry-section-live", WorkStatusTelemetrySectionLiveFixture],
  ["work-status-telemetry-section-rtl", WorkStatusTelemetrySectionRtlFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkStatusTelemetrySectionFixture, WorkStatusTelemetrySectionLiveFixture, WorkStatusTelemetrySectionRtlFixture } from "./work-status-telemetry-section";
```

```ts
  ["work-status-telemetry-section", WorkStatusTelemetrySectionFixture],
  ["work-status-telemetry-section-live", WorkStatusTelemetrySectionLiveFixture],
  ["work-status-telemetry-section-rtl", WorkStatusTelemetrySectionRtlFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/work-status/WorkStatusTelemetrySection.tsx": {
      "module": "src/ui/work-status-telemetry-section.tsx",
      "exports": {
        "WorkStatusTelemetrySection": "WorkStatusTelemetrySection"
      }
    },
```

## packages/nsh/src/ui/icons/names.json, packages/nsh/src/ui/icons/index.ts

No lines: `bar-chart-2` is already registered.

## packages/nsh/DOCUMENTATION.md

```md
| Work status turn stats | `chat/work-status/WorkStatusTelemetrySection.tsx` | `src/ui/work-status-telemetry-section.tsx` on `work-status-primitives`: the collapsible "Turn stats" section, its heading summary (speed and time for a free turn, time and cost for a paid one, "Previous turn" while the session works), a row per figure with its explanation as a tooltip, the cache share in the success tone from 50 %, token counts in the description through `src/lib/i18n/intl` | The turn stats, the idle status and the three formatters of `work-status/telemetry.ts` are props (Lifted props in `units/work-status-telemetry-section/registration.md`): the sync stores, `telemetry.ts` and `presenceContext.ts` are not admitted. The React fixture reads the same turns from a seeded sync store; the NSH fixture gives the stats they produce. The tooltip's `max-w-[min(320px,calc(100vw-24px))]` is `max-w-[320px]` |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `stats?: CompletedTurnStats \| null` | The `stats` the React component derives: `getLatestCompletedTurnStats` of `useSessionMessageRecords` (`sync/sync-context`) while the session is idle, else the previous complete turn retained per runtime, directory and session (`buildSessionMessageRecordsSnapshot`, `getPreviousCompletedTurnStats` of `work-status/telemetry.ts`). Absent: no stats, the section shows only its title |
| `idle?: boolean` | `eligibleForStats`: the session's status from `useDirectorySync` (`sync/sync-context`) is `idle`. It decides "Previous turn" in the heading. Absent: `false` |
| `formatTelemetryDuration?: (ms: number) => string` | `formatTelemetryDuration` of `work-status/telemetry.ts` (not in shared-modules.json). Absent: `String` |
| `formatTelemetryTokens?: (tokens: number) => string` | `formatTelemetryTokens` of `work-status/telemetry.ts`. Absent: `String` |
| `formatThroughputRate?: (tps: number) => string` | `formatThroughputRate` of `work-status/telemetry.ts`. Absent: `String` |
| `reportPresence?: (id: string, present: boolean) => void` | `useReportWorkStatusPresence` of `work-status/presenceContext.ts` (`PresenceContext`): called with `("telemetry", Boolean(sessionId))` and with `false` on cleanup. Absent: nothing reported, as the context's default `null` |

## Needs from other units

- `work-status-primitives` (`./work-status-primitives`, not written yet): `WorkStatusCollapsibleSection` with `id`, `title`, `icon`, `summary`, children, a `testID` on its section and `headingTestID` on the expandable button; `WorkStatusRow` with `label` and `value`; `WorkStatusValue` with `tone` and children.
- `work-status/telemetry.ts` admitted to `shared-modules.json` would let the formatters and the stats come from packages/ui instead of props.

## React test mapping

- Authority, invalidation, same-ID corrections, partial and empty history, and scope changes: the live fixture publishes the explicit native stats or clears them; the test asserts exact headline/row values after each update.
- Initial fold, completion and correction while folded, busy/retry previous-turn retention, and reopening with fresh data: exercise the same expandable heading and assert its state and values. The runtime, directory and session key belong to the host that produces `stats`.
- Response versus whole-turn throughput, previous-turn label, zero and nonzero costs, and per-row values: compare sparse, free, paid and previous-turn fixtures. Expanded metrics are keyboard focus targets with a 300 ms hover tooltip, without a button role or native title.
- React's token-read, request, and store-notification counts measure the host's sync binding. This renderer accepts a projected `stats` snapshot and has no subscription to message records or direct message requests. Carry the counters over when the host is wired, along with the original tests for reverting a message and reopening after a runtime swap.
