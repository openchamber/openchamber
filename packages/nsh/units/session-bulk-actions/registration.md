# session-bulk-actions registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionBulkActionsFixture } from "./fixtures/session-bulk-actions";
```

```tsx
  ["session-bulk-actions", SessionBulkActionsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionBulkActionsFixture } from "./session-bulk-actions";
```

```ts
  ["session-bulk-actions", SessionBulkActionsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/folders/SessionBulkActions.tsx": {
      "module": "src/ui/session-bulk-actions.tsx",
      "exports": {
        "SessionBulkActions": "SessionBulkActions"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Session bulk actions | `session/sidebar/folders/SessionBulkActions.tsx` | `src/ui/session-bulk-actions.tsx`: the bulk action bar while selection mode is on and the bulk delete confirmation, wired to the session UI store (archive, restore, delete), the UI store (deletion dialog, session work, archive on done) and a new folder that starts its rename | The bulk actions hook, the session folders store and the work actions are props (Lifted props in `units/session-bulk-actions/registration.md`). The NSH fixture gives the hook's answer for two selected sessions outside any folder; the React fixture selects them in the multi-select store |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `useSidebarBulkActions?: (args) => SidebarBulkActions` | `useSidebarBulkActions` of `sidebar/folders/useSidebarBulkActions` (not in shared-modules.json). It gets React's arguments, with the changing ones as getters. Absent: selection mode off and actions that do nothing |
| `sessionFolders?: SessionFoldersView` | `useSessionFoldersStore` (not in shared-modules.json): `foldersMap`, `createFolder`, `addSessionsToFolder`, `removeSessionsFromFolders`. Absent: no folders, nothing filed |
| `markSessionsDone?: (sessions) => Promise<...>` | `markSessionsDone` of `sidebar/works/workActions`. Absent: nothing marked |
| `finishBulkDoneWork?: (work, doneIds, archiveOnDone) => ...` | `finishBulkDoneWork` of `sidebar/works/workActions`, called with the UI store's `worktreeArchiveOnDoneEnabled` as React's `finishWorkOnBulkDone` does. Absent: no work finished |

## Needs from other units

- `bulk-action-bar` (`./bulk-action-bar`): `BulkActionBar` with React's props.
- `confirm-dialogs` (`./confirm-dialogs`): `BulkSessionDeleteConfirmDialog` with `value`, `setValue`, `showDeletionDialog`, `setShowDeletionDialog`, `onConfirm`.
