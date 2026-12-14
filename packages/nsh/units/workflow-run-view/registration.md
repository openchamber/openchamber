# workflow-run-view registration

### packages/nsh/harness/Harness.tsx

```ts
import { WorkflowRunViewFixture } from "./fixtures/workflow-run-view";
  ["workflow-run-view", WorkflowRunViewFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkflowRunViewFixture } from "./workflow-run-view";
  ["workflow-run-view", WorkflowRunViewFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/workflows/WorkflowRunView.tsx": {
      "module": "src/ui/workflow-run-view.tsx",
      "exports": {
        "WorkflowRunView": "WorkflowRunView"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "code-sslash",
  "record-circle",
  "stop",
  "time",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_code_sslash from "./code-sslash.svg";
import icon_record_circle from "./record-circle.svg";
import icon_stop from "./stop.svg";
import icon_time from "./time.svg";
  "code-sslash": icon_code_sslash,
  "record-circle": icon_record_circle,
  "stop": icon_stop,
  "time": icon_time,
```

### packages/nsh/DOCUMENTATION.md

```md
| workflow-run-view | `components/chat/workflows/WorkflowRunView.tsx` | `src/ui/workflow-run-view.tsx` | Header, run actions, owner navigation, run detail views and live agent column. Open runs start on Progress, completed runs on Result. Run reveal can send the user back to Progress for an open question. The menu can rerun, copy a result, open the owner, or confirm deletion; active runs cannot be deleted. |
```

## Lifted props

- `workflowRunDetail`: `useWorkflowRunDetail` itself, run in the view's hook scope with the run, the saved script directory and whether detail is wanted. When given, its result wins over `runDetail`.
- `agentsViewProps` and `liveColumnProps` are forwarded to `workflow-agents-view` and `workflow-live-column`; `highlightLines` to `workflow-script-view`.
- A run update redraws the header values and keeps the agents view, the live column and an open menu mounted, as React keeps them under one key.

- `runDetail` and `onDetailWanted`: the result and demand of `useWorkflowRunDetail`, keyed by run identity, state, end time and saved script directory. Absent, the associated views receive no loaded detail or failure. The host keeps a same-run result through detail failures and suppresses stale completions.
- `revealed`: the reveal counter of `useWorkflowPanelStore`. `onOpenOwner` lets that owner select the run before switching the current session to its owner.
- `toolbarFit`: the measured result of `useToolbarFit`. Its four values preserve the full header, hide tab labels, hide action labels, or hide the run title too. Omitted leaves the header unfitted.
- `originLabel`, `createdLabel`, `durationLabel`: translated results of the run origin, time and duration formatters. The default origin uses the known owner, including a deleted or untitled owner. Missing time/duration labels are omitted.
- `sendWorkflowRunAction`, `deleteWorkflowRun`: the runtime actions from `lib/workflows/api`. The delete owner removes the run from the appropriate workflow group only after the request succeeds. Actions are disabled while a run action is pending. The runtime remains responsible for permissions.

## Needs from other units

- `context-panel-header-slot`, `workflow-agents-view`, `workflow-live-column`, `workflow-result-view`, and `workflow-script-view`: the header portal and the body views with their original selected agent, detail, activity and live-log contracts.
- The three view controls are named buttons with a selected state. Enter/Space activate a focused control. The run actions keep their accessible names when labels are fitted away. The shared dropdown owns arrows, selection and Escape. Delete uses the shared confirmation and Escape cancels before any runtime request.
- Fixture states are selected by the `state` parameter; the React fixture mounts the original view with a deterministic detail response, and NSH receives that response through its host contract.
