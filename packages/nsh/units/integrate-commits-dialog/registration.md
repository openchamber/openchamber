# integrate-commits-dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { IntegrateCommitsDialogFixture } from "./fixtures/integrate-commits-dialog";
```

```tsx
  ["integrate-commits-dialog", IntegrateCommitsDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { IntegrateCommitsDialogFixture } from "./integrate-commits-dialog";
```

```ts
  ["integrate-commits-dialog", IntegrateCommitsDialogFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/IntegrateCommitsDialog.tsx": {
      "module": "src/ui/integrate-commits-dialog.tsx",
      "exports": {
        "IntegrateCommitsDialog": "IntegrateCommitsDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Integrate commits dialog | `views/git/IntegrateCommitsDialog.tsx` | `src/ui/integrate-commits-dialog.tsx`: the dialog with the source and target branch, the commits section keyed by worktree, one card per open conflict (a settled one refreshes the section), and "No commits to move" without either | The fixture shows the empty dialog only: with a source, React's section reads git through the runtime APIs, which the reference page does not serve; an empty description is an empty view so the header keeps React's gap |
```

## Lifted props

None: every value comes in through React's own props.

## Needs from other units

- `integrate-commits-section`: `IntegrateCommitsSection` with React's props (`repoRoot`, `sourceBranch`, `worktreeMetadata`, `localBranches`, `defaultTargetBranch`, `openConflicts`, `onConflict`, `refreshKey`, `showHeader`, `onRefresh`).
- `integrate-conflict-card`: `IntegrateConflictCard` with React's props (`conflict`, `directory`, `onActed`, `onSettled`).

## Lifted props

- `section` carries `IntegrateCommitsSection`'s own lifted reads and writes (`computeIntegratePlan`, `getGitCommitSummaries`, `integrateWorktreeCommits`, `setWorktreeMetadata`, `integrationInProgress`, `showAllCommits`, `onShowAllCommitsChange`); `conflictCard` carries `IntegrateConflictCard`'s (`currentSessionId`, `abortIntegrate`, `continueIntegrate`, `listIntegrateConflicts`, the draft and prompt hooks). React's dialog reaches the same operations through `@/lib/git/integrateWorktreeCommits` inside those children. Absent, each child keeps its own default.

## Fixture states

The registered fixture `integrate-commits-dialog` picks one modal by `state` (NSH `host.params.state`; React `?state=` or `#`): `empty` (the default, source `null`, no conflicts), `source` (`feature → main` with a three-commit plan), `conflicts` (an open conflict with two files and a settled one) and `closed` (`open={false}`). Both fixtures answer the same reads: NSH through `section` and `conflictCard`, React through `/api/git/integrate/plan`, `/api/git/commit-summaries`, `/api/git/integrate/conflicts`, `continue` and `abort`. The section is `integrate-section`, each card `integrate-conflict-<last path segment of its temporary worktree>`. The modal itself stays a stand hold (the GTK dialog driver is not qualified), and non-default states need the state parameter on both sides.
