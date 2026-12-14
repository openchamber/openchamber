### `packages/nsh/harness/Harness.tsx`

```tsx
import { CopyValueButtonFixture } from "./fixtures/workflow-result-view";
  ["workflow-result-view", CopyValueButtonFixture],
```

### `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { CopyValueButtonFixture } from "./workflow-result-view";
  ["workflow-result-view", CopyValueButtonFixture],
```

### `packages/nsh/ui-units.json`

```json
    "components/chat/workflows/WorkflowResultView.tsx": {
      "module": "src/ui/workflow-result-view.tsx",
      "exports": {
        "CopyValueButton": "CopyValueButton",
        "WorkflowResultView": "WorkflowResultView"
      }
    },
```

### `packages/nsh/DOCUMENTATION.md`

```md
| Workflow result view | `components/chat/workflows/WorkflowResultView.tsx` | `src/ui/workflow-result-view.tsx`: `WorkflowResultView` and `CopyValueButton`; result notes, run errors, structured output and clipboard feedback | The browser's clipboard fallback uses `execCommand`. NSH writes through the native clipboard and uses the existing clipboard failure translation when the host supplies no error text. There are no React tests beside the result view. |
```

### Lifted props

`CopyValueButton.copyTextToClipboard` replaces `@/lib/clipboard` at the host boundary. It receives the value and returns success or the clipboard error to show. When omitted, the button writes through `nsh.Clipboard`.

### Needs from other units

`./workflow-structured-result` must export `WorkflowStructuredResult` with `node: ResultNode` and `narrow: boolean`.

### Copy control

Tab focuses the button and shows the tooltip and hover fill. Escape closes the tooltip without moving focus. Enter and Space copy the value once, as does a click or tap. Hover shows the tooltip after 300 ms; a touch hold shows it without copying. Each copy control has role `button` and takes its name from `label`. React has no disabled copy state. The structured result and toast controls belong to their own units.
