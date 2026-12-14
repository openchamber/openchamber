# Branch pull request preview registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { BranchPullRequestPreviewFixture } from "./fixtures/branch-pull-request-preview";
```

```tsx
  ["branch-pull-request-preview", BranchPullRequestPreviewFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { BranchPullRequestPreviewFixture } from "./branch-pull-request-preview";
```

```tsx
  ["branch-pull-request-preview", BranchPullRequestPreviewFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/BranchPullRequestPreview.tsx": {
      "module": "src/ui/branch-pull-request-preview.tsx",
      "exports": {
        "BranchPullRequestPreview": "BranchPullRequestPreview"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| `BranchPullRequestPreview` | `packages/ui/src/components/views/git/BranchPullRequestPreview.tsx` | `src/ui/branch-pull-request-preview.tsx` | Assembles the pull preview, revision picker, checks and worktree flows. The runtime host supplies scoped reference reads and mutations. |
```

## Lifted props

- `reference` is the rendered `pullReferenceFromChangeRequest` result with optional listed labels and comment count merged by the owner. It is required because this unit has no admitted reference conversion. `detail` and `latest` are the selected and latest values from `useRepositoryReferenceDetail`.
- `onSelectRevision` requests the selected revision from the scoped reference owner. `refreshDetail` reloads selected and latest details. `refreshProviderReads` invalidates provider reads, forgets the pull status and triggers a new list read; the unit then refreshes detail and calls `onChanged`. `saveText` delegates to `updateRepositoryItemText` in the owner.
- `now` is the result of `useMinuteTickerNow`. `ownProject` is the resolved, normalized project; `linksProject` combines the active project ID and effective links directory. `onWorktreeCreated` opens the new-session draft with the preserved directory override.
- `previewHost` carries `usePullAttachments`, `useThreadActions`, comment update/removal, stack navigation and runtime preview support. `checks` supplies the scoped check reads and failed-check attachment. `actions`, `links`, `labels`, `reviewers`, `reply` and `worktree` carry the corresponding child units' native host bindings.

## Needs from other units

- The preview uses the registered child units directly. Repository reads, repository identity, search and write authorization remain with the owning runtime.
- The reference fixture seeds repository binding, provider capabilities, reference listing and detail. Revision selection rendering, worktree creation and network mutation need runtime verification with the child units present.
