# workflow-structured-result registration

## packages/nsh/harness/Harness.tsx

```
import { WorkflowStructuredResultFixture } from "./fixtures/workflow-structured-result";
  ["workflow-structured-result", WorkflowStructuredResultFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { WorkflowStructuredResultFixture } from "./workflow-structured-result";
  ["workflow-structured-result", WorkflowStructuredResultFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/workflows/WorkflowStructuredResult.tsx": {
      "module": "src/ui/workflow-structured-result.tsx",
      "exports": {
        "WorkflowStructuredResult": "WorkflowStructuredResult"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Workflow structured result | `chat/workflows/WorkflowStructuredResult.tsx`, `lib/workflows/resultModel.ts` (shared) | `src/ui/workflow-structured-result.tsx` on `markdown-renderer`: text folded at 600 characters with Show all / Show less, scalars, an empty dash, bullet and tile lists, tables with tallies, rows that open their detail (row press or the chevron, `expanded` state), cards in a narrow result, records with facts and counted sections, top-level grouped sections divided by a rule | HTML tables have no NSH counterpart: a table is rows of equal-width cells (React's auto column widths and sideways scroll are not reproduced). `<dl>` grids are rows of a label and a value. List bullets are a `•` text (no `list-disc`). `dir="auto"` is dropped (NSH takes the paragraph's direction from its first strong character). `typography-markdown-body` is 14/22 |
```

## Lifted props

None: `lib/workflows/resultModel.ts` is admitted.

## Needs from other units

- `markdown-renderer` (not written yet): `SimpleMarkdownRenderer` (`content`, `singleTilde`, `class`, `enableFileReferences`).
