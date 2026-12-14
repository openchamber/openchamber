# header-session-actions-menu-items registration

### packages/nsh/harness/Harness.tsx

```ts
import { HeaderSessionActionsMenuItemsFixture } from "./fixtures/header-session-actions-menu-items";
  ["header-session-actions-menu-items", HeaderSessionActionsMenuItemsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { HeaderSessionActionsMenuItemsFixture } from "./header-session-actions-menu-items";
  ["header-session-actions-menu-items", HeaderSessionActionsMenuItemsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/layout/HeaderSessionActionsMenuItems.tsx": {
      "module": "src/ui/header-session-actions-menu-items.tsx",
      "exports": {
        "HeaderSessionActionsMenuItems": "HeaderSessionActionsMenuItems"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| header-session-actions-menu-items | `components/layout/HeaderSessionActionsMenuItems.tsx` | `src/ui/header-session-actions-menu-items.tsx` | Adapts the authoritative session and worktree stores to `SessionActionsMenuItems`. Restore addresses the menu's session regardless of which tab is current; it uses the shared restore rule for archived children and reports the result. Archive requests confirmation through the caller. |
```

## Lifted props

- `placement`: the resolved project, folder owner and work ownership from `resolveSessionMenuPlacement`. The owner of this result accounts for the current projects, worktrees, Spaces, active sessions, runtime and nesting. By default a session without project ownership gets no project folder entries.
- `pinned`, `pinnedInWork`, `isChatDirectory`: the results of `isSessionPinnedInMetadata`, `useSessionDisplayStore.pinnedInWork`, and `isChatDirectoryPath`. Absent, no pin or chat-directory restriction is reported.
- `workSessionsInWork`, `onToggleWork`: the nested tracked sessions from `collectNestedWorkInWork` and the action from `toggleSessionWork`. The action gets the selected ID, normalized directory, and the tracked session records.
- `menuSupport`: the shared menu's runtime-resolved shortcuts, machine move source, worktree/folder menu data, and open-to actions. This replaces the desktop and worktree loader hooks for this call site. The shortcut strings come from the effective bindings, including an empty string for unassigned shortcuts.

## Needs from other units

- `session-actions-menu-items`, `session-menu-slots`: hold the menu items and their arrow/key navigation, focus, and menu item labels. This unit chooses which items are enabled and provides their callbacks.
- Machine moves are owned by `SessionMachineMoveItems`; the original machine target tests require that unit's node data and dialog owner. The menu adapter passes the resolved machine source and target together with the original session ID.
- The fixtures accept `state` to set up one global-store state per menu. Archive and Restore actions exercise the actual session menu with an isolated restore callback.
