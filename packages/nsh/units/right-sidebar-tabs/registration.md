# Right sidebar tabs registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProjectContextPanelFixture, rightSidebarTabsFixtures } from "./fixtures/right-sidebar-tabs";
  ["right-sidebar-tabs", ProjectContextPanelFixture],
  ...rightSidebarTabsFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProjectContextPanelFixture, rightSidebarTabsFixtures } from "./right-sidebar-tabs";
  ["right-sidebar-tabs", ProjectContextPanelFixture],
  ...rightSidebarTabsFixtures,
```

## packages/nsh/ui-units.json

```json
    "components/layout/RightSidebarTabs.tsx": {
      "module": "src/ui/right-sidebar-tabs.tsx",
      "exports": {
        "ProjectContextPanel": "ProjectContextPanel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Right sidebar project context | `layout/RightSidebarTabs.tsx` | `src/ui/right-sidebar-tabs.tsx`: project knowledge and the session's active node plan | The caller supplies resolved project ownership, execution directory, worktree availability and the viewed plan. |
```

## Lifted props

- `projectRef` is the owner from `useProjectContextOwner`, after resolving the session directory or machine hub root. The default is no project.
- `executionDirectory` is the remote session directory or the owning project path. The default is the project path if present.
- `projectLabel` is the project label or the formatted directory including home shortening. Without a supplied result the panel uses the project store label or path. The Chats scope uses its translated title.
- `canCreateWorktree` is the Git store's result for the execution directory. The default is false. Chats cannot create worktrees.
- `plan` is `useViewedNodePlan.plan`, defaulting to no plan. Both the session ID and directory must match the current session store.

## Dependencies and controls

`node-plan-view` renders the plan or its read error. `project-notes-todo-panel` owns all project knowledge controls, focus and keyboard behavior. The session-switch controls in the fixtures exercise parent-store changes; this unit adds no controls to the app.
