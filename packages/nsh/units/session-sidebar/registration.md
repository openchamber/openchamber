# session-sidebar registration

## packages/nsh/harness/Harness.tsx

```
import { SessionSidebarFixture } from "./fixtures/session-sidebar";
  ["session-sidebar", SessionSidebarFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { SessionSidebarFixture } from "./session-sidebar";
  ["session-sidebar", SessionSidebarFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/SessionSidebar.tsx": {
      "module": "src/ui/session-sidebar.tsx",
      "exports": {
        "SessionSidebar": "SessionSidebar"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| SessionSidebar | `components/session/SessionSidebar.tsx` | `src/ui/session-sidebar.tsx` | Composes the sidebar header, collection, footer and dialogs. The phone supplies its own list renderer; the host supplies the scoped search, topology and runtime actions. |
```

## Lifted props

- `topology` carries the sorted project list, current worktree discovery, and repository and branch maps. `view` carries the current project, disclosure, archive and loading results. The host owns runtime-sensitive discovery, repository reads, and active-session persistence.
- `collection` carries the precomputed row model, scroller actions, and search status from the collection port. Without it the sidebar shows the appropriate empty state. `connectVisibleCollection` and `holdProjectOrder` preserve the collection's own visibility lifecycle.
- `search` carries the sidebar or phone search state and effective scope. `registerSearchEffects` supplies focus and checkout-reveal behavior without a browser document listener. `registerShortcuts` binds the native user-configured shortcuts while the sidebar is visible. The host retains section, grouping, sort, selection and settings persistence.
- `actions` carries project, Settings, session and worktree operations. The host routes VS Code session-tab creation and preserves the worktree override on a new draft.
- `header`, `listControlsSlot`, `worktreeDialog`, `update`, `projectEdit`, `pinList`, `folder`, `mobilePin`, and `leadAppearance` are the existing child components' lifted state and operations. Update checks distinguish available, current, and error outcomes.

## Needs from other units

- The nine mapped dependencies are imported directly and need to land before runtime verification. `session-project-collection` owns the retained and virtual list behavior; the sidebar does not duplicate it.
- The default reference captures the desktop empty sidebar. Both fixtures accept `state` for the other branches. The standalone row model, folder and section tests remain with their respective units.

