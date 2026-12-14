# Session dialogs

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionDialogsFixture, sessionDialogsVariants } from "./fixtures/session-dialogs";
  ["session-dialogs", SessionDialogsFixture],
  ...sessionDialogsVariants,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { SessionDialogsFixture, sessionDialogsVariants } from "./session-dialogs";
  ["session-dialogs", SessionDialogsFixture],
  ...sessionDialogsVariants,
```

## packages/nsh/ui-units.json

```json
    "components/session/SessionDialogs.tsx": {
      "module": "src/ui/session-dialogs.tsx",
      "exports": {
        "SessionDialogs": "SessionDialogs"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "checkbox",
  "checkbox-blank",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_checkbox from "./checkbox.svg";
import icon_checkbox_blank from "./checkbox-blank.svg";
  "checkbox": icon_checkbox,
  "checkbox-blank": icon_checkbox_blank,
```

## packages/nsh/DOCUMENTATION.md

```md
| Session dialogs | `components/session/SessionDialogs.tsx` | `src/ui/session-dialogs.tsx`: session and worktree confirmation, drawer and desktop presentation, and the directory explorer request | Runtime lookups, event subscriptions, and deletion operations belong to the dialog owner. See `units/session-dialogs/registration.md`. |
```

## Lifted props

| Prop | React owner |
|---|---|
| `directoryDialogOpen`, `onDirectoryDialogOpenChange` | `sessionEvents.onDirectoryRequest` and the directory explorer's open change. |
| `deleteDialog`, `onCloseDeleteDialog` | `sessionEvents.onDeleteRequest`. The event owner applies the Never ask preference and the safe worktree quick-delete check before opening a request. Use the same request object while a confirmation is in flight. |
| `deleteDialogSummaries` | `useSessionUIStore.getWorktreeMetadata` plus worktree status lookup, for the worktree identified through sessions. |
| `worktreeDisplayPath` | `formatPathForDisplay` and `useDirectoryStore.homeDirectory`. |
| `uncommittedCheck`, `canDeleteBranch`, `canRemoveRemoteBranches` | `checkUncommittedChanges`, `canDeleteWorktreeBranch`, and the tracking branch information returned by the checks. |
| `keepSessionCount` | `subscribeSessionsInWorktree` and `readSessionsInWorktree`, using the current child stores. |
| `showDeletionDialog`, `setShowDeletionDialog` | `useUIStore`'s persisted confirmation preference. |
| `useMobileOverlay` | `useDeviceInfo`: mobile, tablet, or touch input. |
| `onConfirmDelete` | `sessionActions`, `useSessionUIStore`, `useRuntimeAPIs`, `useSyncRuntime`, `worktreeManager`, `sessionWorktreeMove`, `worktreeUse`, `worktreeRemovalState`, `worktreeRemovalFlow`, `sessionTabs`, `useProjectsStore`, and `useDirectoryStore` implement removal, moving or archiving sessions, restoring on failure, draft retargeting, the teardown retry, and result notifications. Return true for successful or partially successful session deletion; false keeps the dialog open. The worktree flow takes all selected options, handles the background operation and its eventual outcome, and closes the dialog immediately. |

## Needs from other units

- `DirectoryExplorerDialog` receives its normal `open` and `onOpenChange` props from this unit.
- The list uses NSH layout views and first-strong writing direction for user titles. React's `oc-tile` uses the existing `bg-oc-tile` token. `oc-title-rest` belongs to runtime result toasts, which the confirmation owner provides.

## Reference cases

The main fixture opens a dirty worktree with more than five linked sessions, a removable local branch, and an upstream. Each remaining case is also registered as `session-dialogs-<case id>` so a modal has its own reference. The React fixture dispatches real session requests and provides Git status, branch, and session data. There is no colocated React test file for `SessionDialogs`.
