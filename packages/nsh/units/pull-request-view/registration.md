# Pull request view

## `packages/nsh/harness/Harness.tsx`

```tsx
import { PullRequestViewFixture } from "./fixtures/pull-request-view";
["pull-request-view", PullRequestViewFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { PullRequestViewFixture } from "./pull-request-view";
["pull-request-view", PullRequestViewFixture],
```

## `packages/nsh/ui-units.json`

```json
"components/views/PullRequestView.tsx": {
  "module": "src/ui/pull-request-view.tsx",
  "exports": {
    "PullRequestView": "PullRequestView"
  }
},
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Pull request view | `views/PullRequestView.tsx` | `src/ui/pull-request-view.tsx` | The repository owner supplies resolved directory, discovery, branch status, base and host terminology. |
```

## Lifted props

- `currentDirectory`, `gitDirectory`, `rootIsGitRepo`, `isGitRepo`, `nestedRepos`, `repositoryOptions`, and `unreadable` are resolved by the effective-directory and nested-repository hooks and Git store. The owner runs initial discovery and rechecks on open, loads Git status/branches in the resolved directory, and handles forced retry and repository selection via `ensureNestedRepos` and `selectNestedRepo`.
- `status` supplies the current branch, tracking and ahead count. `remoteBranches` is the branch-store result with `remotes/` stripped; `baseBranch` is the authoritative branch-comparison result after applying repository-binding and worktree hints. Empty stays empty until that result is available.
- `changeRequestTerm` is the provider-registry result for the repository host. The view shares the React translation mapping and defaults to pull request when no provider is known.
- `sectionProps`, `resolutionProps` and `unreadableProps` pass the native child units their scoped integration inputs. Picker selection targets the original discovery root even when the section targets a nested checkout.

The native scrollable overlay enables scroll shadows directly instead of using `as={ScrollShadow}`. The native overlay has no `preventOverscroll` setting; any host-specific scroll chaining requires that primitive. The mapped picker trigger uses `${testID}-trigger`, and the resolution retry button uses `${testID}-retry`.

No React test mounts `PullRequestView` directly. The paired fixtures select one state with `case=<state-id>` because the real React Git and directory stores are shared.
