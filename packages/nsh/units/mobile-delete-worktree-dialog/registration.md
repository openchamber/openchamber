## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileDeleteWorktreeDialogFixture } from "./fixtures/mobile-delete-worktree-dialog";
import { mobileDeleteWorktreeDialogStates } from "../src/ui/mobile-delete-worktree-dialog.states";
  ["mobile-delete-worktree-dialog", MobileDeleteWorktreeDialogFixture],
  ...mobileDeleteWorktreeDialogStates.map(({ id }) => [id, MobileDeleteWorktreeDialogFixture] as const),
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { MobileDeleteWorktreeDialogFixture } from "./mobile-delete-worktree-dialog";
import { mobileDeleteWorktreeDialogStates } from "../../../src/ui/mobile-delete-worktree-dialog.states";
  ["mobile-delete-worktree-dialog", MobileDeleteWorktreeDialogFixture],
  ...mobileDeleteWorktreeDialogStates.map(({ id }) => [id, MobileDeleteWorktreeDialogFixture] as const),
```

## `packages/nsh/ui-units.json`

```json
    "apps/MobileDeleteWorktreeDialog.tsx": {
      "module": "src/ui/mobile-delete-worktree-dialog.tsx",
      "exports": {
        "MobileDeleteWorktreeDialog": "MobileDeleteWorktreeDialog"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Mobile delete worktree dialog | `packages/ui/src/apps/MobileDeleteWorktreeDialog.tsx` | `src/ui/mobile-delete-worktree-dialog.tsx` | Git checks, session discovery and the removal transaction are supplied by the host. The dialog owns the options, confirmation, dismissal and completion callback. |
```

## Lifted props

| Prop | Source and host contract | Default |
|---|---|---|
| `worktreeStatus` | `@/lib/worktrees/worktreeStatus` supplies `checkUncommittedChanges`. Provide its outcome and the remote name from the current worktree's upstream. Supply a new result for each target; clear the old result while checking. | Checking, confirmation disabled |
| `canDeleteBranch` | `@/lib/worktrees/worktreeStatus` supplies `canDeleteWorktreeBranch`. Provide the result for the current project, worktree and branch. | `false` |
| `linkedSessionIds` | `@/sync/sync-context`, `@/stores/useGlobalSessionsStore` and `@/sync/session-children-window` supply live and global active sessions and hold windowed children. Provide the deduplicated IDs for the worktree and its subdirectories. | No linked sessions |
| `removeWorktreeInBackground` | The runtime owns the transaction from `@/lib/worktrees/worktreeManager`, `@/lib/worktrees/worktreeUse`, `@/lib/worktrees/sessionWorktreeMove`, `@/lib/worktrees/worktreeRemovalState`, `@/lib/worktrees/worktreeRemovalFlow`, `@/stores/useDirectoryStore`, `@/sync/session-ui-store` and `@/hooks/useRuntimeAPIs`. It rechecks current sessions, archives or moves them, removes the checkout under the runtime's authority, and switches the directory if needed. It owns retry without teardown, rollback, and progress and result toasts, including messages from `@/lib/boundGitNetworkOperation` and `@/lib/source-control/git-operation-recovery`. Resolve `true` only when React would call `onDeleted`; resolve `false` after reporting a handled failure. | Confirmation disabled until the host supplies a handler |

## Needs from other units

- `MobileOverlayPanel` exposes fixed `panel-*` test IDs for its own controls and boxes. Each fixture mounts one sheet and uses those IDs; all dialog-specific controls and option rows have state-prefixed IDs.

## Fixture states

Select each state by its fixture alias in `mobile-delete-worktree-dialog.states.ts`. The same IDs are accepted through the React `state` query or the NSH `state` host parameter. Use a 320-point viewport for the narrow state. Its branch is empty so the dialog wraps the worktree label. The RTL state loads Arabic. The selected states come from the presses in `interactions.json`.

The behavior and snapshot tests import `react.light.layout.json` and `react.dark.layout.json`, which the verification batch supplies. The base capture also supplies the reference dimensions and fills for controls shared by the state aliases. The layout lanes can compare each alias directly for state-specific content.

The options reset when the sheet closes or the worktree path changes. The host can finish a removal after the sheet closes; its result controls whether `onDeleted` fires.
