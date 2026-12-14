# workflows-navigator registration

### packages/nsh/harness/Harness.tsx

```tsx
import { WorkflowsNavigatorFixture } from "./fixtures/workflows-navigator";
  ["workflows-navigator", WorkflowsNavigatorFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkflowsNavigatorFixture } from "./workflows-navigator";
  ["workflows-navigator", WorkflowsNavigatorFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/workflows/WorkflowsNavigator.tsx": {
      "module": "src/ui/workflows-navigator.tsx",
      "exports": {
        "WorkflowsNavigator": "WorkflowsNavigator"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "file-list-2",
  "link",
  "record-circle",
  "stop",
  "time",
```

### packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; the five `.svg` files are committed.

```ts
import icon_file_list_2 from "./file-list-2.svg";
import icon_link from "./link.svg";
import icon_record_circle from "./record-circle.svg";
import icon_stop from "./stop.svg";
import icon_time from "./time.svg";
  "file-list-2": icon_file_list_2,
  "link": icon_link,
  "record-circle": icon_record_circle,
  "stop": icon_stop,
  "time": icon_time,
```

### packages/nsh/DOCUMENTATION.md

```md
| Workflows navigator | `chat/workflows/WorkflowsNavigator.tsx` | `src/ui/workflows-navigator.tsx` (labels in `workflows-navigator.labels.ts`): search and New (in the context panel header with `ownsHeader`), Needs you (a waiting run leads with its question), Running, Saved (trigger icon or the error mark, description or error, a play button at rest or on hover), History grouped by workflow (first group and the selected run's group open, five runs then Show more, Not saved), no-matches line, touch sizes, selection | `workflowRunLabels.ts`, `workflowRunPresentation.ts` and `work-status/telemetry.ts` are not admitted (they import stores and sync), so their small presentation helpers (run look, saved icon, owner and origin labels, the run time label on `src/lib/i18n/intl`, the duration format) are in the unit's `.labels.ts`; `ScrollableOverlay` is a plain column (the panel around it scrolls); `dir="auto"` text follows NSH's first strong character |
```

## Lifted props

None: `titles` is already React's prop.

## Needs from other units

- `context-panel-header-slot`: `ContextPanelHeaderToolbar` with React's `children`, imported from `./context-panel-header-slot`.
- `action-toolbar`: export `ButtonTooltip`; the search row's New and the saved row's play use `Tooltip` with `side="bottom"`, `sideOffset={6}`.
- Shared modules: admit the pure parts of `components/chat/workflows/workflowRunLabels.ts`, `workflowRunPresentation.ts` and `work-status/telemetry.ts` (split from their store imports), so `.labels.ts` can go.

The fixtures cover awaiting approval, an unsaved history group opened by the selected run, and header ownership (the header slot's inline fallback). The React tagger uses the current search value when locating rows. Native checks require a React root, search field and New button per state and assert action arguments, keyboard activation and accessible names. No React test mounts this navigator.
