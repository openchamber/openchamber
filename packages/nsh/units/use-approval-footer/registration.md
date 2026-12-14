# use-approval-footer registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ApprovalFooterFixture } from "./fixtures/use-approval-footer";
  ["use-approval-footer", ApprovalFooterFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ApprovalFooterFixture } from "./use-approval-footer";
  ["use-approval-footer", ApprovalFooterFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/timeline/useApprovalFooter.tsx": {
      "module": "src/ui/use-approval-footer.tsx",
      "exports": {
        "useApprovalFooter": "useApprovalFooter"
      },
      "hand": true
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Approval footer | `packages/ui/src/components/chat/timeline/useApprovalFooter.tsx` | `src/ui/use-approval-footer.tsx`: passes the transcript snapshot and live assistant IDs to `PendingWorkflowApprovals`, then renders the supplied footer | Approval cards and their controls belong to `pending-workflow-approvals`; this hook has no controls of its own |
```

## Lifted props

None. The hook reads only its five arguments. `emptyCollections` is admitted.

## Needs from other units

`pending-workflow-approvals` must export `PendingWorkflowApprovals` with its React inputs `sessionId`, `messages`, `liveMessageIds`, and `directory`. The paired fixtures use the empty approval store; the pending, displayed-inline, and completed approval cases and controls are owned by that unit. This hook's tests cover the input seam used by the live-row handoff in `workflowApprovals.test.tsx`: every assistant ID of the trailing turn survives, and the base snapshot and directory are forwarded unchanged. The hook has no interaction steps of its own.
