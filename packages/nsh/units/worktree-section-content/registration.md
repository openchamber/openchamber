# worktree-section-content registration

## packages/nsh/harness/Harness.tsx

```tsx
import { WorktreeSectionContentFixture } from "./fixtures/worktree-section-content";
```

```tsx
  ["worktree-section-content", WorktreeSectionContentFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorktreeSectionContentFixture } from "./worktree-section-content";
```

```ts
  ["worktree-section-content", WorktreeSectionContentFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/WorktreeSectionContent.tsx": {
      "module": "src/ui/worktree-section-content.tsx",
      "exports": {
        "WorktreeSectionContent": "WorktreeSectionContent"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "inbox-unarchive",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_inbox_unarchive from "./inbox-unarchive.svg";
```

```ts
  "inbox-unarchive": icon_inbox_unarchive,
```

## packages/nsh/DOCUMENTATION.md

```md
| Worktree section content | `sections/openchamber/WorktreeSectionContent.tsx` | `src/ui/worktree-section-content.tsx`: the select-project and git-only notes, the list title with its info hint, loading and empty lines, worktree rows (label, branch or detached head, path, a delete button hidden until hover on a desktop), archived worktrees with restore and delete, busy archives disabled | The project comes from the shared `useProjectsStore`; everything else React reads from runtime APIs and stores is a prop (`units/worktree-section-content/registration.md`). The React fixture reaches only the no-project and empty states (its worktree list and git check need a runtime git API); the rows, archives, loading, git-only and phone states are in the NSH fixture under `host.params.rows`, held by the behavior test |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `deviceInfo` (`{ isMobile, isTablet }`) | `useDeviceInfo()` (`@/lib/device`). Absent: desktop, actions show on hover |
| `isGitRepository` (`boolean \| null`) | `checkIsGitRepository(projectPath)` (`@/lib/gitApi`) in an effect. Absent: null, not known yet |
| `worktrees`, `isLoadingWorktrees` | `useProjectWorktrees(projectRef, isGitRepo, sessionsKey, listProjectWorktrees)` (`./useProjectWorktrees`, `@/lib/worktrees/worktreeManager`, `useSessions` of `@/sync/sync-context`). Absent: none, not loading |
| `formatPathForDisplay` (`(path) => string`) | `formatPathForDisplay(path, homeDirectory)` (`@/lib/utils`) with `useDirectoryStore`'s `homeDirectory`. Absent: the path as it is |
| `onDeleteWorktree` | `handleDeleteWorktree`: the worktree's sessions and subsessions (`useSessions`, `useSessionUIStore.getWorktreeMetadata`, `useGlobalSessionsStore`, `checkoutHoldsDirectory`) handed to `sessionEvents.requestDelete` (`@/lib/sessionEvents`) |
| `archives`, `archivedWorktreeLabel` | `useProjectWorktreeArchives(canArchiveWorktrees() && isGitRepo ? projectPath : null).archives` and `archivedWorktreeLabel` (`@/lib/worktrees/worktreeArchive`). Absent: no archives; the label falls back to title, branch, then the path's last segment |
| `archiveBusyIds`, `onRestoreArchive`, `onDeleteArchive`, `archiveDialog` | `useWorktreeArchiveActions()` (`components/views/archive/useWorktreeArchiveActions.ts`): `busyIds`, `restore`, `remove`, `dialog` |

## Needs from other units

- `settings-section`: `SettingsSection` with React's `title`, `titleAccessory` and children.
- `settings-info-hint`: `SettingsInfoHint` with its text as children.
