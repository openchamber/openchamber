# Git view

## packages/nsh/harness/Harness.tsx

```tsx
import { GitViewFixture } from "./fixtures/git-view";
  ["git-view", GitViewFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { GitViewFixture } from "./git-view";
  ["git-view", GitViewFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/GitView.tsx": {
      "module": "src/ui/git-view.tsx",
      "exports": {
        "GitView": "GitView"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| `components/views/GitView.tsx` | `src/ui/git-view.tsx` | Composes Git controls and dialogs from a host-supplied view; Git operations and repository state remain in their owning runtime. The update-branch description draws the branch in monospace as React does and gives the dialog its plain-text description for accessibility. |
```

## Lifted props

- `view` carries the result of repository selection and probing. `useEffectiveDirectory`, `useDraftRemoteTarget`, `useProjectRepositories`, `useGitStore` and `useWorktreeBootstrapPending` distinguish no directory, preparation, pending refresh, failed reads, missing repositories and ready repositories.
- `view.scope` carries the selected working or review scope, with inputs and handlers produced by `useUnifiedGitPanel`, `useWorkingHeaderControls`, `useGitHeaderActions`, `useLastTurnDiff`, `useGitPanelRepositories`, `useCommitBox` and `useDiffViewEditor`. The host uses the original `diffScope` and `targetFilePath` to request a scope or reveal a file.
- `view.scope.header` carries the binding, identity applicability, tracked branch, remotes, source-control auth, and pull-request state. The host preserves the runtime and repository guards used by `useGitIdentitiesStore`, `useBranchComparisonBase`, `useBranchPullRequestRequest`, `gitAuthors.ts`, `applyIdentity.ts`, the source-control stores and `repository-binding.ts`.
- The branch update, integrate, commit, stash, retry, review, publish and dirty-switch props carry the operation handlers and state produced by their owners. This includes `useReviewFlowStart`, `useIntegrateConflicts`, `useGitOperationRecovery`, `useGitPublishChooser`, `useContributorDestinationChooser`, `branchIntegration.ts`, `boundGitNetworkOperation.ts`, `retryStash.ts` and `useCommitCelebration`. The host keeps the commit-before-checkout order, explicit push destinations and recovery ownership.
- `view.gitmojiPicker` carries `useGitmojiList`'s entries and the commit box's insert handler. The native `Command` preserves the shared fuzzy rank and owns keyboard selection.
- `onLayout` replaces the root DOM ref used to measure the panel.

## Needs from other units

- Repository, branch, commit, review and dialog units use their React export names. The host supplies native JSX for scope controls and publish confirmation.
- Native `DialogDescription` accepts a string, so its inline branch name currently inherits the dialog description style.

## Fixture limits

The reference fixture seeds independent Git stores for checking, nested discovery, unreadable, clean working and commit review branches. The worktree error has a single rejected refresh followed by a successful retry. The fixtures do not publish, change repository settings, resolve conflicts, or execute Git operations.
