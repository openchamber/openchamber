# Workflows panel

## `packages/nsh/harness/Harness.tsx`

```tsx
import { WorkflowsPanelFixture } from "./fixtures/workflows-panel";
["workflows-panel", WorkflowsPanelFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { WorkflowsPanelFixture } from "./workflows-panel";
["workflows-panel", WorkflowsPanelFixture],
```

## `packages/nsh/ui-units.json`

```json
"components/chat/workflows/WorkflowsPanel.tsx": {
  "module": "src/ui/workflows-panel.tsx",
  "exports": {
    "WorkflowsPanel": "WorkflowsPanel"
  }
},
```

## `packages/nsh/src/ui/icons/names.json`

```json
"arrow-left",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_arrow_left from "./arrow-left.svg";
"arrow-left": icon_arrow_left,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Workflows panel | `chat/workflows/WorkflowsPanel.tsx` | `src/ui/workflows-panel.tsx` | The panel owner supplies project runs, saved workflows, screen state and runtime actions. |
```

## Lifted props

- `sessionId`, `savedDirectory`, `runs`, `saved`, and `titles` carry the session, project scope, run store, saved list and owner-label hook results. The owner remains responsible for loading the list and refreshing after a writer session finishes.
- `selectedId`, `screen`, `revealed`, `actions` and `formProps` carry the workflow panel store's selection, screen, reveal counter, draft actions and writer session. Existing UI-store availability, mobile state and sidebar width still provide native defaults.
- `runViewProps` passes the run view's detail results and actions.
- `savedPageProps` passes the saved page's time, origin, duration and state-look labels and its refresh. `startSavedWorkflow`, `rerunWorkflowRun`, `fetchWorkflowRunDetail` and `loadSavedWorkflows` are the owning runtime's functions. The panel uses them only when the user asks to start or run again.
- `initialSidebarOpen` defaults to React's open sidebar and allows both starting arrangements in the paired fixtures.

## Needs from other units

- `new-workflow-form`, `saved-workflow-page`, `workflow-run-dialog`, `workflow-run-view` and `workflows-navigator` supply the corresponding screens using their native props.
- `workflows-start-screens` supplies `WorkflowsEnableState` and `WorkflowsEmptyState`. The empty-state new button uses `${testID}-new`.
- The landed resizable sidebar uses a logical half-point end border for the React inset edge. Pane measurements retain the 680/640-point hysteresis and do not replace the resize primitive's own drag state.

Pass a full case ID through `case` to either fixture. The React panel's availability, active session, list, and screen are global stores, so distinct starting cases mount independently; the default wide case has the paired layout comparison. The React fixture uses the real stores and panel, with local responses for start, rerun, detail, and the deliberately pending approval request.

The two `workflowApprovals.test.tsx` cases that mount `WorkflowsPanel` map to the native decline argument and both disabled buttons during the request, and to selecting Progress when the existing run is revealed from Script. The reveal assertion includes an open question. The other cases exercise child components or the chat transcript and remain owned there.

The existing web and Electron panels and the drawer on hosted and Capacitor mobile keep their React startup and actions. VS Code continues to show workflow approval in chat and has no Workflows panel. Native Shell uses the injected owner actions and does not add another way to start workflows.
