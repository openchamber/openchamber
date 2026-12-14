# Workflow question block registration

## Lifted props

`answerWorkflowQuestion?: (run, answer) => Promise<void>` stands for `@/lib/workflows/api.ts`. Supply the answer action for the run's directory and feed the updated `run` back to the unit when the workflow event arrives. Without an action, submission shows the existing failure toast and keeps the draft available.

## Needs from other units

The landed `src/ui/input/input.tsx` has no equivalent of the React input's `dir="auto"` or `nativeEvent.isComposing` prop/event. The unit uses its native text direction and `onSubmit` behavior. The chat's waiting-page scroll integration can use the card's `nativeID`, which holds the exact `workflowQuestionPageId` used in React.

## `packages/nsh/harness/Harness.tsx`

```tsx
import { WorkflowQuestionBlockFixture } from "./fixtures/workflow-question-block";
  ["workflow-question-block", WorkflowQuestionBlockFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { WorkflowQuestionBlockFixture } from "./workflow-question-block";
  ["workflow-question-block", WorkflowQuestionBlockFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/workflows/WorkflowQuestionBlock.tsx": {
      "module": "src/ui/workflow-question-block.tsx",
      "exports": {
        "WorkflowQuestionBlock": "WorkflowQuestionBlock"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "send-plane",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_send_plane from "./send-plane.svg";
  "send-plane": icon_send_plane,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Workflow question block | `components/chat/workflows/WorkflowQuestionBlock.tsx` | `src/ui/workflow-question-block.tsx` | The host supplies the answer action and mounts the shared toaster. The card exposes its waiting-page key as `nativeID`; the chat's DOM scrolling hook has no native counterpart in this unit. The shared Input leaves typed-text direction and IME submission to the host. No colocated React test. |
```
