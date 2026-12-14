# use-branch-push registration

The codemod cannot draft a hook; these lines are written by hand.

### packages/nsh/harness/Harness.tsx

```tsx
import { UseBranchPushFixture } from "./fixtures/use-branch-push";
  ["use-branch-push", UseBranchPushFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { UseBranchPushFixture } from "./use-branch-push";
  ["use-branch-push", UseBranchPushFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/git/useBranchPush.tsx": {
      "module": "src/ui/use-branch-push.tsx",
      "exports": {
        "useBranchPush": "useBranchPush"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| useBranchPush | `views/git/useBranchPush.tsx` | `src/ui/use-branch-push.tsx`: `useBranchPush(directory, branch, deps)` returns `push`, `pushForReview` and `dialogs`. It reports a busy operation, preserves the result of `isCurrent`, finishes acquired operations, and selects the same info or error message as React. | The host supplies the publish and contributor chooser results, operation recovery and bound review transfer. The reference fixture runs the real React hook with in-memory Git and source-control responses. |
```

## Lifted props

The third argument `deps: BranchPushDeps` carries the results of the unadmitted hooks and runtime. With no `startOperation`, push reports Git busy. Review with no directory returns `false` without starting recovery or showing a toast. A host that can start recovery but supplies no transfer gets the generic failure and releases the operation.

- `startOperation` is `useGitOperationRecovery(directory, git, sourceControl).start()`. Forward each full `GitOperationRead` to the acquired operation's `onOperation`.
- `preparePush` is `useGitPublishChooser({ directory, branch, chooseContributor }).prepare('push', options)` with the action bound. The chooser owns the branch decision; `undefined` as the branch argument does not prevent pushing the current branch.
- `reviewPush` binds `directory`, `git` and `sourceControl` in `runBoundReviewPush`. It receives the original review intent and operation callback.
- `classifyFailure` maps the host's bound/recovery error classes and the chooser's `errorMessage` result. Map a bound error before a pending error: `GitOperationResultError` extends `BoundGitNetworkOperationError` and therefore uses the bound error handling in React, typically a title-only error. The hook owns the localized invalid-review message and the generic request-error fallback.
- `publishContext`, `onPublishSelect`, `confirmDialog` are `chooser.context`, `chooser.settle`, `chooser.confirmDialog`. `contributorCandidates`, `onContributorSelect` are `contributor.candidates`, `contributor.settle`. No context or candidates means no visible dialog; an empty candidate array still opens the chooser. The confirmation returned by the real chooser never opens from this hook, which does not request `beforeCommit`.

## Fixture and behavior coverage

- The hook owns no trigger. Both fixtures give its two actions the same enabled/disabled `button` roles and translated names, `Push` and `Push for review`. Tab goes through them in order and skips disabled buttons. Enter and Space activate the focused button; clicking the busy action is allowed and produces an info toast. The Arabic switch is a fixture control using the language store and NSH locale loader.
- Publish initially focuses the destination branch field and Enter submits when a remote is selected. Contributor Publish initially focuses the dialog; Tab moves to the first candidate when one exists. Escape closes either dialog and passes `null`. The fixture's open marker tracks the real React popup and the NSH chooser prop, and the behavior test checks the dialog itself before playing the next key.
- There is no direct React test for `useBranchPush`. The neighboring `useGitPublishChooser.test.ts` cases (tracked upstream, sole remote and missing tracked remote) are represented by `tracked`, `ok` and `publish-ready`. The NSH assertions check transferred refs and chooser results. The chooser's target-selection policy remains in the lifted host function.

## Needs from other units

- `publish-dialog` (`PublishDialog`, `context`, `onSelect`) and `contributor-destination-dialog` (`ContributorDestinationDialog`, `candidates`, `onSelect`) are both pending on this base. They own their form/row layout and per-control tags, native modal focus and the dialog's keyboard interactions. The hook imports them directly; no replacement views are shipped here.
