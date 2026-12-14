# workflow-run-card registration

## packages/nsh/harness/Harness.tsx

```tsx
import { WorkflowRunCardFixture } from "./fixtures/workflow-run-card";
```

```tsx
  ["workflow-run-card", WorkflowRunCardFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkflowRunCardFixture } from "./workflow-run-card";
```

```ts
  ["workflow-run-card", WorkflowRunCardFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/workflows/WorkflowRunCard.tsx": {
      "module": "src/ui/workflow-run-card.tsx",
      "exports": {
        "WorkflowRunCard": "WorkflowRunCard"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "record-circle",
  "stop",
  "time",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_record_circle from "./record-circle.svg";
import icon_stop from "./stop.svg";
import icon_time from "./time.svg";
```

```ts
  "record-circle": icon_record_circle,
  "stop": icon_stop,
  "time": icon_time,
```

## packages/nsh/DOCUMENTATION.md

```md
| Workflow run card | `chat/workflows/WorkflowRunCard.tsx` | `src/ui/workflow-run-card.tsx`: turned off or unavailable when workflows are not shown (`useUIStore`, `selectWorkflowsShown`), loading with busy dots, load failed, gone; the run's name opening it in the workflows panel (a plain name in VS Code), the state chip, description, phases with done/total, the question block, the error of a failed or stopped run, Run and Decline, Stop, Resume (not for version 1 runs), an action sent once with the buttons disabled until it settles and a toast when it fails | `dir="auto"` on the name, description, phases and error (NSH picks a paragraph's direction from its text); the state chip's color is the token React's CSS variable names |
```

## Lifted props

- `run?: WorkflowRun | null` and `status?` stand for `lib/workflows/store` (`useWorkflowRun(sessionId, runId)`, `bySession[sessionId].status`). Absent, no run, still loading.
- `workflowRunLook?` stands for `components/chat/workflows/workflowRunPresentation` (`workflowRunLook`). Absent, no state chip.
- `sendWorkflowRunAction?` stands for `lib/workflows/api` (used by `useWorkflowRunAction` in `workflowRunPresentation`); the pending state of that hook is the unit's own. Absent, the action buttons do nothing.
- `openWorkflowRunInPanel?` stands for `lib/workflows/panel`.
- `isVSCodeRuntime?: boolean` stands for `lib/desktop` (`isVSCodeRuntime`). Absent, not VS Code: the name opens the panel.

## Needs from other units

- `workflow-question-block`: `WorkflowQuestionBlock` with `run`.
- `tooltip`: `Tooltip` (`content`, `triggerClass`, `sideOffset`) stands in for React's `Tooltip`/`TooltipTrigger asChild` and `ButtonTooltip`, as `ui-units.json` maps `ButtonTooltip`.
