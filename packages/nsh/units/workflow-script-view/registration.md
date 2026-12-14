# workflow-script-view registration

## packages/nsh/harness/Harness.tsx

```
import { WorkflowScriptViewFixture } from "./fixtures/workflow-script-view";
  ["workflow-script-view", WorkflowScriptViewFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { WorkflowScriptViewFixture } from "./workflow-script-view";
  ["workflow-script-view", WorkflowScriptViewFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "code-sslash",
  "file-list-2",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_code_sslash from "./code-sslash.svg";
import icon_file_list_2 from "./file-list-2.svg";
  "code-sslash": icon_code_sslash,
  "file-list-2": icon_file_list_2,
```

## packages/nsh/ui-units.json

```json
    "components/chat/workflows/WorkflowScriptView.tsx": {
      "module": "src/ui/workflow-script-view.tsx",
      "exports": {
        "WorkflowScriptView": "WorkflowScriptView"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| WorkflowScriptView | `components/chat/workflows/WorkflowScriptView.tsx` | `src/ui/workflow-script-view.tsx` | Saved status, run arguments, live or recorded logs, and the original script stay in the same order. The native grids use React's track definitions. Highlighted lines are displayed as native styled runs from the renderer's span output; malformed or out-of-date output falls back to the exact source line. The saved path exposes its full value through the native row tooltip. |
```

## Lifted props

- `highlightLines(source)`: `useHighlightedLines(source, 'javascript')`, called inside the script's `useHook` scope with the normalized source. Its result wins over `highlightedLines`.

- `highlightedLines`: the `useHighlightedLines` result for the current script with line endings normalized to `\n`, including `carriedLines` while loading. Absent or failed shows the plain source; it does not hide the script.

## Needs from other units

- `workflow-result-view`: `CopyValueButton` with `value`, `label` and a `testID` forwarded to its focusable button.
- `workflow-structured-result`: `WorkflowStructuredResult` accepts the shared `readResult` result with `narrow`.

The fixture warms the real React highlighter so the stable sampled state is highlighted. The native fixture supplies those generated span shapes for the same script. No React test directly mounts this module. Runtime and clipboard behavior have not been run.

