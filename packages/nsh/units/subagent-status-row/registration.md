# subagent-status-row registration

## packages/nsh/harness/Harness.tsx

```
import { SubagentStatusRowFixture } from "./fixtures/subagent-status-row";
  ["subagent-status-row", SubagentStatusRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { SubagentStatusRowFixture } from "./subagent-status-row";
  ["subagent-status-row", SubagentStatusRowFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/work-status/SubagentStatusRow.tsx": {
      "module": "src/ui/subagent-status-row.tsx",
      "exports": {
        "SubagentStatusRow": "SubagentStatusRow"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Subagent status row | `chat/work-status/SubagentStatusRow.tsx`, `subagentCost.ts`, `session/sessionActivityDurationFormat.ts` (shared) | `src/ui/subagent-status-row.tsx` on `work-status-primitives`, `subagent-live` and `session-activity-duration`: state icons, identity and report tooltips, current and finished durations, blocker text, context fill, tokens and cost | The caller supplies look, elapsed time, formatted tokens and live readings from the row, timing and directory stores. The shared row owns native focus, tooltip interaction and touch sizing. |
```

## packages/nsh/src/ui/icons/names.json

```json
  "alert",
  "record-circle",
  "time",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_alert from "./alert.svg";
import icon_record_circle from "./record-circle.svg";
import icon_time from "./time.svg";
  "alert": icon_alert,
  "record-circle": icon_record_circle,
  "time": icon_time,
```

## Lifted props

- `subagentRowLook`: `subagentRowLook(row)` from `./useSubagentRows`. Absent, the row shows the neutral clock without an added accessible status.
- `subagentElapsedMs`: `subagentElapsedMs(row.child)` from `./useSubagentRows`. Absent, a finished row shows the localized zero duration.
- `activityStartedAt`: the child's observed turn start from `sync/session-activity-timing`. Absent, no current-turn duration. Permission and question always take precedence.
- `sessionReadDirectory`: the resolved child location from `sync/session-read-directory`. Omitted, the default resolver leaves the child's directory unchanged. A missing resolved directory falls back to the panel's directory.
- `formattedTelemetryTokens`: `formatTelemetryTokens(row.tokens)` from `./telemetry`. Absent, the formatter's empty result is `0`; a token slot is rendered only for a positive row total.
- `activity`: the resolved live activity consumed by `subagent-live`. Absent, the dependency shows the identity line.
- `context`: the Native `SubagentContextValue` inputs (`messages`, `providers`, `usageTone`) from the resolved child history and model catalog, forwarded through its existing interface. Absent, the dependency shows no context reading.

## Needs from other units

- `work-status-primitives`: the clickable row owns button role, name, expanded state, native Enter/Space activation and keyboard-visible focus. A row without `onClick` has no button role or activation; it is a Tab stop only when it has a tooltip. The tooltip opens after 300 ms on hover or when keyboard-focused, closes on Escape, and inherits touch long-press and placement from the primitive. `labelDir="auto"` needs to keep text aligned to the UI start side; touch sizing comes from the primitive's Work Status context. `WorkStatusValue` takes a JSX child and applies warning color to it.
- `subagent-live`: takes `activity` on `SubagentActivityText` and the resolved directory, messages, providers and tone at the `SubagentContextValue` boundary.
- `session-activity-duration`: takes `startedAt`, `running`, `className` and `testID`. It owns the live timer and its accessible description.

## React test coverage

There is no `SubagentStatusRow*.test.tsx`. The row assertions from `WorkStatusSubagentsSection.test.tsx` map to the native fixture as follows.

| React case | Native assertion |
| --- | --- |
| Unknown, busy, retry and settled; failed last turn | Clock, record, done and failed icon IDs, retry text and settled duration |
| Permission before question before timer | Both flags produce permission, a question alone produces question, both hide an observed timer, and context stays visible |
| Child outside the project; child found live after a move | Detached opacity and identity; moved live tool and context readings are seeded only in the resolved directory |
| Cached child with no usage | Title and clock, no cost or token slot |
| Current-turn duration while running and expanded | Observed start ticks without a prop change, and no timer is mounted for missing start, blockers or a settled row; section folding belongs to the parent |
| Identity while working and on completion | Quiet activity hides the tool call; full activity shows it; the finished report appears only in the tooltip |
| Spent tokens exclude cache reads | The row shows the supplied `117.9K` rather than the cached amount |
| Silence alert; background work without false silence | Silence is shown for the quiet child and suppressed for the background child |
| Ordering, status inference from directory snapshots/global observations, and opening the Subagents panel | The section owns sorting, status derivation and heading navigation. This row takes their results and tests the corresponding rendered icons, labels and child activation. |

Fixture clocks are paused for layout reads so the timer and silence text stay comparable. The live clock behavior test enables ticks. Both fixtures use Ukrainian for layout reads and can render English for behavior assertions. The RTL state keeps its right-to-left frame and Arabic title and agent.
