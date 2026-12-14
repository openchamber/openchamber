# saved-workflow-page registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SavedWorkflowPageFixture } from "./fixtures/saved-workflow-page";
```

```tsx
  ["saved-workflow-page", SavedWorkflowPageFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SavedWorkflowPageFixture } from "./saved-workflow-page";
```

```ts
  ["saved-workflow-page", SavedWorkflowPageFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/workflows/SavedWorkflowPage.tsx": {
      "module": "src/ui/saved-workflow-page.tsx",
      "exports": {
        "SavedWorkflowPage": "SavedWorkflowPage"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "edit",
  "file-list-2",
  "record-circle",
  "stop",
  "time",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_edit from "./edit.svg";
import icon_file_list_2 from "./file-list-2.svg";
import icon_record_circle from "./record-circle.svg";
import icon_stop from "./stop.svg";
import icon_time from "./time.svg";
```

```ts
  "edit": icon_edit,
  "file-list-2": icon_file_list_2,
  "record-circle": icon_record_circle,
  "stop": icon_stop,
  "time": icon_time,
```

### packages/nsh/DOCUMENTATION.md

```md
| Saved workflow page | `chat/workflows/SavedWorkflowPage.tsx` | `src/ui/saved-workflow-page.tsx`: the header toolbar (name, kind when wide, edit with its tooltip, run, disabled while the script has an error), the error or the description, the triggers card, the runs card (count, All/Failed filter, the first five runs with state glyph, time, origin and the error of a failed run, duration, show more) and the script card (file, phases, arguments); wide lays the cards out in `auto-fit` columns of at least 288 pt | The run labels, durations and state looks come from modules that are not shared (`workflowRunLabels`, `telemetry`, `workflowRunPresentation`), and the saved workflows' refresh from `lib/workflows/saved`: props (registration.md). React's `ButtonTooltip` is the edit button's NSH tooltip. `titles` stays in the props for React's callers; NSH reads origins through `runOrigin` |
```

## Lifted props

- `runTimeLabel?: (at) => string`: `useRunTimeLabel()` (`components/chat/workflows/workflowRunLabels.ts`).
- `runOrigin?: (run) => string`: `useRunOrigin(titles)` (same module).
- `formatDuration?: (ms) => string`: `formatTelemetryDuration` (`components/chat/work-status/telemetry.ts`).
- `workflowRunLook?: (state) => { icon, color?, labelKey }`: `workflowRunLook` (`components/chat/workflows/workflowRunPresentation.ts`).
- `refreshSavedWorkflows?: (directory, triggeredRuns) => void`: `useSavedWorkflowsRefresh` (`lib/workflows/saved.ts`), called whenever the directory or the triggered runs' states change; the caller keeps the periodic refresh.

## Needs from other units

- `context-panel-header-slot` (`./context-panel-header-slot`): `ContextPanelHeaderToolbar`.
- `saved-workflows-view` (`./saved-workflows-view`): `SavedWorkflowTriggers` with `directory` and `workflow`.
- `action-toolbar` (landed): React's `ButtonTooltip` is not exported; the page uses `rowTooltip` on a wrapper.
