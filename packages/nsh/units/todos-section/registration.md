# todos-section registration

## packages/nsh/harness/Harness.tsx

```
import { TodosSectionFixture } from "./fixtures/todos-section";
  ["todos-section", TodosSectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { TodosSectionFixture } from "./todos-section";
  ["todos-section", TodosSectionFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "draggable",
  "lock",
  "send-plane",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_draggable from "./draggable.svg";
import icon_lock from "./lock.svg";
import icon_send_plane from "./send-plane.svg";
  "draggable": icon_draggable,
  "lock": icon_lock,
  "send-plane": icon_send_plane,
```

## packages/nsh/ui-units.json

```json
    "components/session/project-context/TodosSection.tsx": {
      "module": "src/ui/todos-section.tsx",
      "exports": {
        "TodosSection": "TodosSection"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| TodosSection | `components/session/project-context/TodosSection.tsx` | `src/ui/todos-section.tsx` | The shared todo helpers own completion, dependency and ordering rules. The native pan responder starts on the handle after 8 points, moves sibling rows, and persists once on release using the nearest row center. The editor uses a growing native input with Enter to commit, Escape to cancel, and blur to commit. The row context and dropdown menus use the ported knowledge actions. |
```

## Lifted props

- `maxLength`: `PROJECT_TODO_TEXT_MAX_LENGTH` from `lib/projectContextApi`, with the same default of 1000 characters.
- `draft`: the current project's todo draft, as accepted by `KnowledgeComposer`. The host can supply its draft hook result for persistence across mounts.

## Needs from other units

- `knowledge-composer`: `KnowledgeComposer` with the `draft`, `testID`, field, and add action.
- `knowledge-actions`: `KnowledgeMenu` and `KnowledgeRowContextMenu` with per-item IDs and disabled state. The context wrapper accepts a render function in NSH.

## React tests mapped

- `ProjectNotesTodoPanel.test.tsx` mounts the section for todo completion and peer updates. The native test asserts the exact todo ID and completed value and the resulting order with the other entries preserved. Loading and reconciling concurrent server updates belongs to the enclosing panel.
- Filtering, create, edit, abort, blur, delete, clear, linked plan, send targets, disabled options, and drag are covered through the section. The test driver uses a native drag; the recorded cross-runtime interaction format has no drag operation.

Both fixtures use the live list and controls, including the actual React text editor and menus. The `pointer=fine` fixture option uses desktop hover reveal. Native keyboard-visible descendant styling uses the same group selector; layout and input behavior have not been run.

