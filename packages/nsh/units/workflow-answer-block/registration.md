## packages/nsh/harness/Harness.tsx

```tsx
import { WorkflowAnswerBlockFixture } from "./fixtures/workflow-answer-block";
  ["workflow-answer-block", WorkflowAnswerBlockFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { WorkflowAnswerBlockFixture } from "./workflow-answer-block";
  ["workflow-answer-block", WorkflowAnswerBlockFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/workflows/WorkflowAnswerBlock.tsx": {
      "module": "src/ui/workflow-answer-block.tsx",
      "exports": {
        "WorkflowAnswerBlock": "WorkflowAnswerBlock"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Workflow answer block | `components/chat/workflows/WorkflowAnswerBlock.tsx` | `src/ui/workflow-answer-block.tsx`: workflow prose, formatted JSON, and selectable raw JSON; the format toggle preserves focus and shows its help on hover, keyboard focus or a touch hold | NSH has no description-list, term, definition or list-item accessibility roles. The equivalent content stays in reading order, and unordered arrays retain the list role. |
```

## Lifted props

None. `answer` already carries the parsed value and display tree from `lib/workflows/model.ts`. The optional `defaultRaw` and `onRawChange` expose the initial view and its changes; the default remains formatted.

## Needs from other units

`markdown-renderer` supplies `SimpleMarkdownRenderer` with React's `content`, `singleTilde`, `className`, and `enableFileReferences` props. The text-answer branch uses that export directly.

## Interaction contract

The JSON toggle is a button named by its visible label. Its pressed state is on while raw JSON is visible. Tab puts keyboard focus on it, Enter and Space switch the format once, and the button keeps focus. The focus treatment is the app's keyboard-only fill. The tooltip describes the view the button will switch to. Hover, keyboard focus and a touch or pen hold reveal it. Escape dismisses it without changing the format. A touch hold does not toggle it. The React unit has no disabled, loading or error branch; its caller decides whether an answer exists.
