# work-status-workflows-section registration

## packages/nsh/harness/Harness.tsx

```tsx
import { WorkStatusWorkflowsSectionFixture } from "./fixtures/work-status-workflows-section";
  ["work-status-workflows-section", WorkStatusWorkflowsSectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkStatusWorkflowsSectionFixture } from "./work-status-workflows-section";
  ["work-status-workflows-section", WorkStatusWorkflowsSectionFixture],
```

## packages/nsh/src/ui/icons/names.json

```json
  "alert",
  "record-circle",
  "stop",
  "time",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_alert from "./alert.svg";
import icon_record_circle from "./record-circle.svg";
import icon_stop from "./stop.svg";
import icon_time from "./time.svg";
  "alert": icon_alert,
  "record-circle": icon_record_circle,
  "stop": icon_stop,
  "time": icon_time,
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/chat/work-status/WorkStatusWorkflowsSection.tsx": {
      "module": "src/ui/work-status-workflows-section.tsx",
      "exports": {
        "WorkStatusWorkflowsSection": "WorkStatusWorkflowsSection"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| WorkStatusWorkflowsSection | `components/chat/work-status/WorkStatusWorkflowsSection.tsx` → `src/ui/work-status-workflows-section.tsx` | Everything the section reads from stores and runtime arrives as props (see the unit's registration.md): runs, panel availability, the run actions and their pending run, agent waits, the state looks, presence. A state glyph's color is the look's resolved color (`tintColor`), not a CSS variable. `labelDir` and `dir="auto"` follow from NSH's first-strong paragraph direction. Rows carry test IDs derived from the run, phase index and agent key. The pending (busy) state of a run's actions is a prop, so the React fixture cannot show it; the behavior test does not either. |
```

## Lifted props

- `runs?: readonly WorkflowRun[]`: `lib/workflows/store` `useSessionWorkflowRuns(sessionId)` (with `selectWorkflowsShown`). Absent: none, so the section draws nothing.
- `panelAvailable?: boolean`: `!isVSCodeRuntime()` from `lib/desktop`. Absent: true.
- `openWorkflowRunInPanel?: (directory, sessionId, runId) => void`: `lib/workflows/panel`.
- `openChildSession?: (childId, label, childDirectory?) => void`: `./useOpenChildSession`.
- `pendingRunId?: string | null` and `onRunAction?: (run, action) => void`: `useWorkflowRunAction` of `components/chat/workflows/workflowRunPresentation` (it sends `sendWorkflowRunAction` and toasts `chat.workflow.actionFailed`; the caller does that and sets the pending run).
- `agentWait?: (sessionId) => "permission" | "question" | null`: `useWorkflowAgentWait` (`sync/global-blocking-requests`). Absent: no agent waits.
- `workflowRunLook?: (state) => WorkflowStateLook` and `workflowAgentLook?: (state, wait) => WorkflowStateLook`: `workflowRunLook` / `workflowAgentLook` of the same module (icon, color, label key). Absent: no glyph and no state in the row's accessibility label.
- `onPresenceChange?: (id, present) => void`: `./presenceContext` `useReportWorkStatusPresence("workflows", runs.length > 0)`.

## Needs from other units

- `work-status-primitives`: `WorkStatusCollapsibleSection`, `WorkStatusRow`, `WorkStatusRowAction` and `WorkStatusValue` with React's props (`className`, `onClick`, `ariaLabel`, `labelDir`, `tooltip`, `leading`, `value`, `tone`, `disabled`, `summary`, `icon`, `defaultExpanded`) plus `testID` on each, which this unit and its fixture use for the section, its rows and the row actions.

## React fixture

The React fixture turns workflows on in `useUIStore`, puts each state's runs into `useWorkflowRunsStore` under its own session, and adds a permission and a question for the waiting agents to `useGlobalBlockingRequestsStore`. A state with a directory shows the panel layout; one without shows the phase tree, as React does when it cannot open the panel. It tags the section, every row in order (`workflowRowIds`) and each run's action buttons (`workflowRunActionIds`) with `Tagger`.
