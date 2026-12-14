# workflow-run-dialog registration

Register `WorkflowRunDialogFixture` under each state ID. Both fixtures fill the viewport so the modal and its `50vh` form share the same geometry. Capture `workflow-run-dialog-narrow` at 360×720 in both lanes. The other fixtures use 1280×800. The RTL fixture loads Arabic in each runtime before mounting the dialog.

## packages/nsh/harness/Harness.tsx

```tsx
import { WorkflowRunDialogFixture } from "./fixtures/workflow-run-dialog";
  ["workflow-run-dialog", WorkflowRunDialogFixture],
  ["workflow-run-dialog-empty-args", WorkflowRunDialogFixture],
  ["workflow-run-dialog-no-args", WorkflowRunDialogFixture],
  ["workflow-run-dialog-one-field", WorkflowRunDialogFixture],
  ["workflow-run-dialog-pending", WorkflowRunDialogFixture],
  ["workflow-run-dialog-refused", WorkflowRunDialogFixture],
  ["workflow-run-dialog-choice-invalid", WorkflowRunDialogFixture],
  ["workflow-run-dialog-textarea-first", WorkflowRunDialogFixture],
  ["workflow-run-dialog-long", WorkflowRunDialogFixture],
  ["workflow-run-dialog-narrow", WorkflowRunDialogFixture],
  ["workflow-run-dialog-rtl", WorkflowRunDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkflowRunDialogFixture } from "./workflow-run-dialog";
  ["workflow-run-dialog", WorkflowRunDialogFixture],
  ["workflow-run-dialog-empty-args", WorkflowRunDialogFixture],
  ["workflow-run-dialog-no-args", WorkflowRunDialogFixture],
  ["workflow-run-dialog-one-field", WorkflowRunDialogFixture],
  ["workflow-run-dialog-pending", WorkflowRunDialogFixture],
  ["workflow-run-dialog-refused", WorkflowRunDialogFixture],
  ["workflow-run-dialog-choice-invalid", WorkflowRunDialogFixture],
  ["workflow-run-dialog-textarea-first", WorkflowRunDialogFixture],
  ["workflow-run-dialog-long", WorkflowRunDialogFixture],
  ["workflow-run-dialog-narrow", WorkflowRunDialogFixture],
  ["workflow-run-dialog-rtl", WorkflowRunDialogFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/workflows/WorkflowRunDialog.tsx": {
      "module": "src/ui/workflow-run-dialog.tsx",
      "exports": {
        "WorkflowRunDialog": "WorkflowRunDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Workflow run dialog | `chat/workflows/WorkflowRunDialog.tsx`, `lib/workflows/args.ts` (shared) | `src/ui/workflow-run-dialog.tsx`: form fields, request defaults, implicit Return submission from a sole single-line input, validation, failure and pending states | Shared control gaps listed in `units/workflow-run-dialog/registration.md` |
```

## Lifted props

None. The dialog gets all workflow data and the run callback through `request`. It uses the admitted `lib/workflows/args.ts` for drafts and validation.

## Needs from other units

- `dialog`: `DialogDescription` takes one string. The dialog supplies the combined accessible description and lays out each original note in its own row. The unit supplies its localized close control because `DialogContent` does not expose a close label or ID. The native modal leaves focus unassigned when it has no text fields; React focuses the popup itself. The shared primitive also needs the React mobile sheet policy.
- `input`, `textarea`, `switch` and `select`: the React labels activate their associated controls on press. The native controls need focus handles to support this, and to focus an initial textarea that follows a switch or select.
- `input`: the shared primitive does not forward the native `keyboardType` or `submitBehavior`; React requests a decimal keypad for scalar numbers and integers, and Return keeps focus when the form does not close.
- `textarea`: the shared primitive owns its minimum height and does not expose React's `rows` hint or the inline emoji picker. Its translated resize handle is `adjustable`; React exposes a horizontal `separator`.
- `select`: the shared trigger needs Ctrl+N/P aliases for ArrowDown/Up inside the open list. It owns list placement, item focus and focus restoration.
- Backdrop press, form scroll and textarea resize are tested headless. Interaction steps have no pointer offset, scroll or drag.

## React test coverage

There are no tests of `WorkflowRunDialog` in `packages/ui`. The two declared-args cases in `lib/workflows/panelModels.test.ts` map to the default and prior values, exact Run payload, and the required-field and numeric errors in `tests/ui/workflow-run-dialog.test.tsx`.
