# open-chamber-tool-output registration

## packages/nsh/harness/Harness.tsx

```tsx
import { OpenChamberToolOutputFixture } from "./fixtures/open-chamber-tool-output";
  ["open-chamber-tool-output", OpenChamberToolOutputFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { OpenChamberToolOutputFixture } from "./open-chamber-tool-output";
  ["open-chamber-tool-output", OpenChamberToolOutputFixture],
```

## packages/nsh/src/ui/icons/names.json

```json
  "checkbox-blank-circle",
  "record-circle",
  "stop",
  "time",
  "user-3",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_checkbox_blank_circle from "./checkbox-blank-circle.svg";
import icon_record_circle from "./record-circle.svg";
import icon_stop from "./stop.svg";
import icon_time from "./time.svg";
import icon_user_3 from "./user-3.svg";
  "checkbox-blank-circle": icon_checkbox_blank_circle,
  "record-circle": icon_record_circle,
  "stop": icon_stop,
  "time": icon_time,
  "user-3": icon_user_3,
```

## packages/nsh/ui-units.json

The codemod found the unit already written (the port came first), so this entry is by hand.

```json
    "components/chat/message/parts/OpenChamberToolOutput.tsx": {
      "module": "src/ui/open-chamber-tool-output.tsx",
      "exports": {
        "OpenChamberToolOutput": "OpenChamberToolOutput"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| OpenChamberToolOutput | `components/chat/message/parts/OpenChamberToolOutput.tsx` → `src/ui/open-chamber-tool-output.tsx` | Every action's body is ported; the envelopes parse with the shared `openChamberToolEnvelope` schemas and the context-panel opens go through `useUIStore`. The usage table's four-column CSS grid is one row per provider (name `w-[112px]`, bar, value, reset `max-w-[192px]`). `whitespace-pre-wrap break-words` paragraphs are plain texts (NSH keeps newlines and wraps). The workflow state's color is the look's resolved color. The panel availability, schedule and quota formatting, workflow look and run lookup, and session opening arrive as props (see registration.md). |
```

## Lifted props

- `panelsAvailable?: boolean`: `./toolResultContext` `usePanelsAvailable(isMobile)` (reads `RuntimeAPIContext`'s `runtime.isVSCode`). Absent: `!isMobile`.
- `formatSchedule?: (schedule) => string`: `components/session/scheduledTaskSchedule`. Absent: empty.
- `quotaDisplayMode?`, `formatQuotaResetLabel?`, `formatQuotaRowValue?`, `formatWindowLabel?`: `stores/useQuotaStore` (`displayMode`) and `lib/quota` (with `useUIStore`'s `timeFormatPreference`, which the caller passes into its formatter). Absent: used percent, no reset, no value, the raw window key.
- `workflowRunLook?: (state) => WorkflowRunLook`: `components/chat/workflows/workflowRunPresentation`. Absent: the raw state name.
- `workflowRunDirectory?: (sessionId, runId) => string | undefined` and `openWorkflowRunInPanel?`: `lib/workflows/store` `useWorkflowRun` and `lib/workflows/panel`. Absent: no "open workflow" action.
- `openSession?: (sessionId, directory) => void`: `components/chat/chatColumnSession` `useChatColumnActions().openSession`.

## Needs from other units

- `tool-result-parts`: `RawToggleContext` as an NSH context of the raw-toggle element, read by its `Actions` (React keeps it in `toolResultContext.ts`, which is no unit), and `Actions`, `Field`, `List`, `ListRow`, `Section`, `SessionLinkRow`, `Warning`, `WebLinkRow`, `OpenActionInput` with React's props.
- `wait-tool-output`: `PrWatchedBody`, `WaitStartedBody`, `WaitListedBody` (`data`).
- `generated-images`: `GeneratedImages` (`part`, `paths`, `onShowPopup`).
- `usage-progress-bar`: `UsageProgressBar` (`percent`, `tonePercent`, `className`).

## React fixture

Each state wraps the output in React's caller's `space-y-2` box with a raw toggle button. Usage, screenshots and workflow runs are left out of the states: their text comes from formatters and stores the NSH side receives as props.
