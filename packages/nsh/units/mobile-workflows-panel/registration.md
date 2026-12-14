# Mobile workflows panel

## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileWorkflowsPanelFixture } from "./fixtures/mobile-workflows-panel";
  ["mobile-workflows-panel", MobileWorkflowsPanelFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MobileWorkflowsPanelFixture } from "./mobile-workflows-panel";
  ["mobile-workflows-panel", MobileWorkflowsPanelFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/workflows/MobileWorkflowsPanel.tsx": {
      "module": "src/ui/mobile-workflows-panel.tsx",
      "exports": {
        "MobileWorkflowsPanel": "MobileWorkflowsPanel"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Mobile workflows panel | `packages/ui/src/components/chat/workflows/MobileWorkflowsPanel.tsx` | `src/ui/mobile-workflows-panel.tsx` | The header uses a native slot receiver in place of a DOM portal. The workflow panel owns all controls and supplies the leave event when a child session opens. |
```

## Lifted props

- `onLeave` is the existing required caller prop. The wrapper forwards it to `WorkflowsPanel` as the value formerly carried by `LeaveWorkStatusContext` from `components/chat/work-status/leaveWorkStatus.ts`.
- Optional `workflowPanelProps` forwards inputs exposed by the native `WorkflowsPanel`. Without it the child uses its own defaults. The fixture uses `shown` (`lib/workflows/availability.ts`), `isMobile` (`stores/useUIStore.ts`), `runs` (`lib/workflows/store.ts`), `savedDirectory` (`lib/workflows/project.ts`), `agentWaits` (`components/chat/workflows/workflowRunPresentation.ts`), and `setCurrentSession` (`sync/session-ui-store.ts`).

## Needs from other units

- `context-panel-header-slot`: `ContextPanelHeaderSlotProvider` accepts `value` as a native receiver `(content: JSX.Element) => void`. `ContextPanelHeaderToolbar` publishes its header row to the receiver while mounted and clears it on teardown. With no receiver, the toolbar stays inline. The panel keeps its 40 pt header slot mounted even when empty.
- `workflows-panel`: accept and forward `onLeave` into the child-session action. On mobile the action first selects the agent session with its own directory, then calls `onLeave` once. The run fixture supplies the inputs above. The waiting agent row must expose `workflow-agent-${agent.key}` and keep its button role, name and keyboard activation from the list. The first six focus stops in the populated fixture are All workflows, the three view buttons, Stop, and the phase disclosure. The seventh is the waiting agent.
- The parent owns no controls or loading, error, or disabled branches. The fixtures exercise both header states, the null directory and the mobile leave path. Child-only states and controls belong to the corresponding workflows units. The leave interaction covers the drawer-close case in `workflowApprovals.test.tsx`.
