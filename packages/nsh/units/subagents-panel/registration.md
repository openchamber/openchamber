# Subagents panel

## packages/nsh/harness/Harness.tsx

```tsx
import { SubagentsPanelFixture, subagentsPanelVariants } from "./fixtures/subagents-panel";
  ["subagents-panel", SubagentsPanelFixture],
  ...subagentsPanelVariants,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { SubagentsPanelFixture, subagentsPanelVariants } from "./subagents-panel";
  ["subagents-panel", SubagentsPanelFixture],
  ...subagentsPanelVariants,
```

## packages/nsh/ui-units.json

```json
    "components/chat/subagents/SubagentsPanel.tsx": {
      "module": "src/ui/subagents-panel.tsx",
      "exports": {
        "SubagentsPanel": "SubagentsPanel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Subagents panel | `components/chat/subagents/SubagentsPanel.tsx` | `src/ui/subagents-panel.tsx`: child status and task disclosures, reports, request cards, and totals | The owner supplies the projected child rows, directory-scoped request and task data, and the child-session navigation action. |
```

## Lifted props

- `rows` is the ordered result of `useSubagentRows(currentSessionId, directory)`, including request, activity, reporting and cost flags. The empty default matches the hook's empty result.
- `detailsBySession` carries the child directory's form and permission collections from `useDirectorySync`, the task string from `useSubagentTask`, and runtime bindings needed by each request card. The panel reads the detail map only for expanded rows.
- `openChildSession` is the result of `useOpenChildSession`. It opens a read-only chat tab on desktop, or navigates on phones and in VS Code. The panel supplies the exact child ID, display label and directory, and hides the button when its own directory is unavailable.
- `rowPresentation` passes the status row's existing lifted values, including `subagentRowLook`, `subagentElapsedMs`, and the timing, directory and token-formatting adapters it needs.

## Needs from other units

- `SubagentStatusRow` renders the expand/collapse control and accepts the row's test ID. Request controls are owned by `FormCard` and `PermissionCard`.
- `SimpleMarkdownRenderer` uses the report text with single-tilde formatting and file references disabled. Report error color is inherited from the wrapper.
- The native task scroller renders one pre-wrapped text view with first-strong writing direction, corresponding to React's `pre`.

No React test is colocated with the panel. The React fixture seeds its actual session, status, message, form and permission stores. The native test covers cost and completion totals, automatic request expansion, reversible user toggles, report and task text, and navigation arguments.
