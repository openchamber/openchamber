# pull-request-section registration

### packages/nsh/harness/Harness.tsx

```tsx
import { PullRequestSectionFixture } from "./fixtures/pull-request-section";
  ["pull-request-section", PullRequestSectionFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { PullRequestSectionFixture } from "./pull-request-section";
  ["pull-request-section", PullRequestSectionFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/git/PullRequestSection.tsx": {
      "module": "src/ui/pull-request-section.tsx",
      "exports": {
        "PullRequestSection": "PullRequestSection"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "arrow-right",
  "git-close-pull-request",
  "git-pr-draft",
  "upload-2",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_right from "./arrow-right.svg";
import icon_git_close_pull_request from "./git-close-pull-request.svg";
import icon_git_pr_draft from "./git-pr-draft.svg";
import icon_upload_2 from "./upload-2.svg";
  "arrow-right": icon_arrow_right,
  "git-close-pull-request": icon_git_close_pull_request,
  "git-pr-draft": icon_git_pr_draft,
  "upload-2": icon_upload_2,
```

### packages/nsh/DOCUMENTATION.md

```md
| Change request section | `views/git/PullRequestSection.tsx` | `src/ui/pull-request-section.tsx`: branch status, history, creation, generated descriptions, stacks, review pushes and patchsets | The host supplies binding and provider authority, status and watching, generation, writes and post-write reconciliation. |
```

## Lifted props

- `repositoryHost`, `descriptorOf`, `descriptorRegistered`, `binding` and `hostAuthChecked` are the values from the repository host/binding hooks, provider registry and auth store. `connected` and `authChecked` are the auth result for the binding's first read context. Without these results the component has no registered provider, readable status or connected mutation authority.
- `branchStatus` is the existing status store's entry for the active runtime, branch and account. The host owns active context registration, status fetching, ageing and tracking. `host.refresh` refreshes that entry. `host.refreshProviderReads` refreshes the provider's followed item. Binding and capability failures have their own retry actions.
- `capabilities` is the scoped `sourceControl.capabilities` outcome. `detectedUpstream` is the authoritative output of `useDetectedUpstreamRepo`; `parentChangeRequest` is the freshest open parent for the selected base, excluding the provider default. Both default to absent.
- `singleCommitTitle` carries the title inference from `getGitLog` when one commit is in the current range. `changeIdPreflight` carries `useChangeIdPreflight` for the range reported by `host.onRangeChange`. `host.addChangeId` checks and amends the captured tip, then refreshes preflight whether it succeeds or fails.
- `preferDraft` reads the saved creation-kind preference; `host.onDraftKindChange` persists the choice. The form keeps per-runtime, directory and branch drafts and a user's explicit base selection. `isVSCode` suppresses the walkthrough action.
- `host.generate` submits the current base, head, provider descriptor and notes through the existing description generator. `host.create` owns mutation idempotency, reconciliation of unknown outcomes, retry refreshes and linking the created change request to a current session only in the matching checkout. It must reject stale or unauthorized writes. `branchPush` supplies the native hook's operation preparation and dialog dependencies; a review-host write uses its `pushForReview` path.
- The preview's reference is built from the open request with `pullReferenceFromChangeRequest` from `components/references/pullReference.ts`, the narrow module split out of `listBackedReferences.ts` (which re-exports it), exactly as React's `BranchPullRequestPreview` builds it. `listedPull` is the optional lifted result of React's `useListedPull` (the provider's listed reference for the same number); when it matches the request, its labels and comment count replace the built ones, as React merges them. Absent, the built reference stands, which is what React shows until the listing answers or on providers without reference search.
- `preview` carries `BranchPullRequestPreview`'s own lifted inputs (cached `detail` and `latest`, `refreshDetail`, `saveText`, revision choice, project, preview host and editors). `refreshProviderReads` defaults to `host.refreshProviderReads` for the previewed item, as React's preview calls `sourceControl.refreshProviderReads` for it.
- `host.openSettings`, `host.openExternal`, and `host.openWalkthrough` preserve the existing navigation destinations. The walkthrough target includes the selected account, request number and source repository.

## Needs from other units

- `source-control-account-control`, `branch-pull-request-preview` and `review-push-fields` use the React props. The branch push hook takes host-supplied setup, failure classification, and scoped transfer operations.

## Fixture waits

- Both fixtures draw `pull-request-section-settled` (a 1 px absolute marker in the frame) once the scene has no read in flight. NSH's inputs are synchronous, so it is always drawn; the React fixture removes it while any answering stubbed read (binding, auth, capabilities, upstream, branches, `/api/git/log`, description generation, creation) is pending and draws it two animation frames after the last one answered. Reads a state keeps pending on purpose (binding and capability loading, generation and creation pending, the Change-Id read in `review-loading`, and the preview's provider reads) do not hold it back. Every interaction waits for it after choosing a state and at its end.
- Manual refresh keeps its button busy for at least 600 ms. The React fixture also hides the marker while a tagged refresh button is disabled (a MutationObserver on `disabled`). The NSH fixture's manual (non-silent) `host.refresh` takes `PR_REFRESH_MS` (650 ms, past the floor), so the section's busy period ends as that call resolves without a further wait, and the marker returns on the next task, after the section's `finally` has cleared it.
- Open requests (`live`, `review-upload`, `review-patchset`, `review-uploaded`): React's preview reads (`changeRequestContext`, `references`) stay pending, so its detail is `loading`; the NSH fixture passes `preview.detail` as `loading`; both build the reference from the same request.

## Controls and scope

- The base select and radio/options menus use their native keyboard navigation, focus restoration, and accessible names. Notes autofocus on reveal; Remove clears and hides the field. Refresh keeps its busy indicator for at least 600 ms. Create and Generate preserve their disabled conditions, and review push requires a ready Change-Id check with at least one eligible commit.
- React web, Electron, VS Code, hosted mobile and Capacitor keep their existing runtime adapters and provider policy. Native Shell calls only the host operations with the same directory and authority.
