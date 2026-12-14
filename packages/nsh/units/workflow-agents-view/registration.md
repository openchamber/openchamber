# workflow-agents-view registration

### packages/nsh/harness/Harness.tsx

```tsx
import { WorkflowAgentsViewFixture } from "./fixtures/workflow-agents-view";
  ["workflow-agents-view", WorkflowAgentsViewFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkflowAgentsViewFixture } from "./workflow-agents-view";
  ["workflow-agents-view", WorkflowAgentsViewFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/workflows/WorkflowAgentsView.tsx": {
      "module": "src/ui/workflow-agents-view.tsx",
      "exports": {
        "AgentDetails": "AgentDetails",
        "WorkflowAgentsView": "WorkflowAgentsView"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "alert",
  "braces",
  "record-circle",
  "stop",
  "time",
```

### packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; the five `.svg` files are committed.

```ts
import icon_alert from "./alert.svg";
import icon_braces from "./braces.svg";
import icon_record_circle from "./record-circle.svg";
import icon_stop from "./stop.svg";
import icon_time from "./time.svg";
  "alert": icon_alert,
  "braces": icon_braces,
  "record-circle": icon_record_circle,
  "stop": icon_stop,
  "time": icon_time,
```

### packages/nsh/DOCUMENTATION.md

```md
| Workflow agents view | `chat/workflows/WorkflowAgentsView.tsx` | `src/ui/workflow-agents-view.tsx` (looks and formats in `.labels.ts`): `WorkflowAgentsView` (the question block, the run's status line, the phase strip with progress and duration, each phase folding by default once done while the run is open, its model, spend and count, the rows of steps, questions and agents in start order, live activity inline or below, the summary with agents, duration, tokens and cost) and `AgentDetails` (the error, loading, the answer, the prompt toggle, open the agent's session); durations tick on the shared clock | The agent detail request, the agent's wait (permission or question), its model and opening a child session are the host's: lifted props; `workflowRunPresentation.ts`, `work-status/telemetry.ts` and `subagentCost.ts` are not admitted, so the agent look table and the duration, token and cost formats are in `.labels.ts`; the phase strip does not scroll sideways (NSH scroll views have one axis per view; it wraps into its width) |
```

## Lifted props

- `agentWait` and `agentModel` may be the React hooks themselves; each row calls them inside its own `useHook` scope. `answerWorkflowQuestion` is forwarded to `workflow-question-block`.

- `fetchAgentDetail` stands for `fetchWorkflowAgentDetail` (`lib/workflows/api.ts`). Absent: the details say loading failed.
- `agentWait` stands for `useWorkflowAgentWait` (`workflowRunPresentation.ts`, the global blocking requests store). Absent: no wait.
- `agentModel` stands for `useWorkflowAgentModel` (the agent's model from its session's latest reply). Absent: the agent's own `model`.
- `openChildSession` stands for `useOpenChildSession(directory)` (`work-status/useOpenChildSession.ts`). Absent: no Open session button.
- `useDurationTickerNow` is NSH's shared clock (`src/ui/clock.ts`); nothing lifted.

## Needs from other units

- `subagent-live` (`SubagentActivityText`), `workflow-agent-place` (`WorkflowAgentPlace`), `workflow-answer-block` (`WorkflowAnswerBlock`), `workflow-question-block` (`WorkflowQuestionBlock`) with React's props.
- Shared modules: admit the pure parts of `workflowRunPresentation.ts`, `work-status/telemetry.ts` and `work-status/subagentCost.ts`.
