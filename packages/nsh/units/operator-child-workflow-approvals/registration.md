# Operator child workflow approvals

## packages/nsh/harness/Harness.tsx

```tsx
import { OperatorChildWorkflowApprovalsFixture } from "./fixtures/operator-child-workflow-approvals";
  ["operator-child-workflow-approvals", OperatorChildWorkflowApprovalsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { OperatorChildWorkflowApprovalsFixture } from "./operator-child-workflow-approvals";
  ["operator-child-workflow-approvals", OperatorChildWorkflowApprovalsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/workflows/OperatorChildWorkflowApprovals.tsx": {
      "module": "src/ui/operator-child-workflow-approvals.tsx",
      "exports": {
        "OperatorChildWorkflowApprovals": "OperatorChildWorkflowApprovals"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Operator child workflow approvals | `chat/workflows/OperatorChildWorkflowApprovals.tsx` | `src/ui/operator-child-workflow-approvals.tsx`: pending approvals in descendant order, with the proposing chat named above each card | The caller supplies live workflow runs until the workflow store is admitted. Native views have no arbitrary DOM data attributes. The card owns its controls. |
```

## Lifted props

`sessionWorkflowRuns` carries the current result of `useSessionWorkflowRuns` from `@/lib/workflows/store` by child session ID. The caller owns loading, workflow availability, and live updates. An omitted entry produces no approvals for that child.

`chatWidth` carries the effective width applied by `@/hooks/useChatWidthAttribute` in React. The default column caps at 768 points; the wider column caps at 1024.

## Needs from other units

`workflow-run-card` receives React's `sessionId` and `runId` plus `run`, the snapshot returned by React's `useWorkflowRun`. The card owns opening the run, approving or declining, tooltips, the disabled state during an action, and the action tests. The approvals column and its proposer captions are static.

The fixture passes each card its own `testID`. The awaiting-approval card uses that ID on its root and the `-name`, `-status`, `-description`, `-approve`, and `-decline` suffixes on the corresponding elements. The React fixture tags the same elements so the layout dump reads each text separately.
