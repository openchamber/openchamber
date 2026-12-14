# pending-workflow-approvals registration

## packages/nsh/harness/Harness.tsx

```
import { PendingWorkflowApprovalsFixture } from "./fixtures/pending-workflow-approvals";
  ["pending-workflow-approvals", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-empty", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-one-missing", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-all-deduplicated", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-live-parts", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-empty-live-fallback", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-chat-question", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-panel-question", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-vscode-question", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-answered", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-declined", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-child", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-narrow", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-rtl", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-uk", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-live-transition", PendingWorkflowApprovalsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { PendingWorkflowApprovalsFixture } from "./pending-workflow-approvals";
  ["pending-workflow-approvals", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-empty", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-one-missing", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-all-deduplicated", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-live-parts", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-empty-live-fallback", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-chat-question", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-panel-question", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-vscode-question", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-answered", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-declined", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-child", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-narrow", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-rtl", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-uk", PendingWorkflowApprovalsFixture],
  ["pending-workflow-approvals-live-transition", PendingWorkflowApprovalsFixture],
```

## packages/nsh/ui-units.json

```
    "components/chat/ErrorResponseDetails.tsx": {
      "module": "src/ui/error-response-details.tsx",
      "exports": {
        "ErrorResponseDetails": "ErrorResponseDetails"
      }
    },
    "components/chat/LongErrorText.tsx": {
      "module": "src/ui/long-error-text.tsx",
      "exports": {
        "LongErrorText": "LongErrorText"
      }
    },
    "components/chat/message/parts/PlainDiffFallback.tsx": {
      "module": "src/ui/plain-diff-fallback.tsx",
      "exports": {
        "PlainDiffFallback": "PlainDiffFallback"
      }
    },
    "components/chat/message/parts/toolRow/ToolScrollableSection.tsx": {
      "module": "src/ui/tool-scrollable-section.tsx",
      "exports": {
        "ToolScrollableSection": "ToolScrollableSection"
      }
    },
    "components/chat/workflows/PendingWorkflowApprovals.tsx": {
      "module": "src/ui/pending-workflow-approvals.tsx",
      "exports": {
        "PendingWorkflowApprovals": "PendingWorkflowApprovals"
      }
    },
    "components/views/git/ChangedPathLabel.tsx": {
      "module": "src/ui/changed-path-label.tsx",
      "exports": {
        "ChangedPathLabel": "ChangedPathLabel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Pending workflow approvals | `chat/workflows/PendingWorkflowApprovals.tsx` | `src/ui/pending-workflow-approvals.tsx`: approvals and questions that are missing an inline proposal, with nonempty live tool parts taking precedence over the snapshot, and a separate child session approval list | The host supplies session runs and live parts for the requested message IDs and directory, the VS Code flag, optional wider chat columns, and the action and panel bindings of the child units. |
```

## Lifted props

- `readRuns(sessionId)` supplies `useSessionWorkflowRuns`, including its availability filter. No adapter means no own approvals.
- `readLiveParts(messageIds, directory)` supplies `useSessionPartsForMessages` as a reactive map read. Only called for a session with pending cards. Missing and empty arrays fall back to the transcript snapshot.
- `isVSCodeRuntime` supplies `isVSCodeRuntime`, so panel questions also appear in chat in VS Code.
- `wider` supplies the chat column's width setting.
- `cardProps` and `childApprovalsProps` forward the corresponding ported child unit bindings.

## Needs from other units

- `workflow-run-card`: accepts the same `sessionId` and `runId` as React, plus the resolved run and its lifted callbacks. Its top-level `testID` and button IDs identify each action.
- `operator-child-workflow-approvals`: the fixture passes the child reader `readRuns` and `cardProps`; the component consumes the admitted global active-session list, or its own supplied session binding. Update this seam when integrating its port if the names differ.

## React test mapping

`workflowApprovals.test.tsx` has two footer-specific tests. The first maps to missing approval, decline, and session-switch assertions. The second drives live parts independently of the historical snapshot and asserts that the footer cedes the card. The owning timeline unit displays the replacement inline card. The panel, agent and work-status tests in that file belong to those components. The native fixture also drives a child approval with no own pending run, panel-origin questions on both runtime types, and the run-button arguments.
