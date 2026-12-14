# source-board-actions registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SourceBoardActionsFixture } from "./fixtures/source-board-actions";
```

```tsx
  ["source-board-actions", SourceBoardActionsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SourceBoardActionsFixture } from "./source-board-actions";
```

```ts
  ["source-board-actions", SourceBoardActionsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sourceBoard/SourceBoardActions.tsx": {
      "module": "src/ui/source-board-actions.tsx",
      "exports": {
        "SourceBoardActions": "SourceBoardActions",
        "SourceBoardPullLinks": "SourceBoardPullLinks",
        "SourceBoardReviewDraft": "SourceBoardReviewDraft",
        "SourceBoardStateMenuItems": "SourceBoardStateMenuItems"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "arrow-go-back",
  "attachment-2",
  "chat-check",
  "chat-new",
  "chat-off",
  "git-close-pull-request",
  "git-pr-draft",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_go_back from "./arrow-go-back.svg";
import icon_attachment_2 from "./attachment-2.svg";
import icon_chat_check from "./chat-check.svg";
import icon_chat_new from "./chat-new.svg";
import icon_chat_off from "./chat-off.svg";
import icon_git_close_pull_request from "./git-close-pull-request.svg";
import icon_git_pr_draft from "./git-pr-draft.svg";
```

```ts
  "arrow-go-back": icon_arrow_go_back,
  "attachment-2": icon_attachment_2,
  "chat-check": icon_chat_check,
  "chat-new": icon_chat_new,
  "chat-off": icon_chat_off,
  "git-close-pull-request": icon_git_close_pull_request,
  "git-pr-draft": icon_git_pr_draft,
```

## packages/nsh/DOCUMENTATION.md

```md
| Source board actions | `sourceBoard/SourceBoardActions.tsx` | `src/ui/source-board-actions.tsx`: `SourceBoardActions` (merge or submit with its method menu and confirmation, cancel a queued or auto merge, update branch and rebase with confirmation, the submit notes, a change on top, the Attach menu with the current session, a new session, a worktree and a change on top), `SourceBoardPullLinks`, `SourceBoardReviewDraft`, `SourceBoardStateMenuItems` (close reasons, reopen, ready and draft, discussion close reasons) on the shared `mergeChoice`, `branchAction`, `referencePickerItems` and provider terminology | The runtime APIs, stores and hooks it reads are props (`units/source-board-actions/registration.md`); the merge's fireworks origin (no DOM element); the browser `title` on the submit notes. Both fixtures reach merge, method menu, busy, queue, auto merge, submit notes, branch actions, every state menu, pull links and review drafts; the current-session item is not a fixture state (the session id lives in a global store that would change every other state) |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `runtime.sourceControl` | `useRuntimeAPIs().sourceControl` (`@/hooks/useRuntimeAPIs`), only the eight writes the unit sends (`SourceBoardSourceControl`). Absent: no write runs |
| `runtime.descriptor` | `useSourceControlProvider(provider)` (`@/lib/source-control/providers/registry`). Absent: `unknownProviderDescriptor` |
| `runtime.notify` | `toast.success` / `toast.message` / `toast.error` (`@/components/ui`) |
| `runtime.newMutationKey` | `newMutationKey` (`components/sourceBoard/mutationKey.ts`) |
| `runtime.forgetLabelWrite` | `forgetLabelWrite` (`components/references/labelWrites.ts`) |
| `runtime.claimWrite`, `runtime.releaseWrite`, `busy` (`confirm`, `merge`, `branch` or `base`) | `claimChangeRequestWrite`, `releaseChangeRequestWrite`, `useChangeRequestWrite` (`components/sourceBoard/changeRequestWrites.ts`). Absent: every claim succeeds, nothing is busy |
| `runtime.readMergeMethod`, `runtime.rememberMergeMethod` | `readMergeMethod`, `rememberMergeMethod` (`components/views/git/mergeMethodPreference.ts`). Absent: squash, not remembered |
| `runtime.celebrate` | `useFireworksCelebration().triggerFireworks({ kind: 'merge', volleys })` (`@/contexts/FireworksContext`) |
| `runtime.attachToComposer` | `resolveComposerReferences` with `readTrackerItemDetail` and `readTrackerDescriptor`, then `usePendingComposerReferences.push` and the failure toast |
| `liveMerge` | `useTrackedRecords` (`@/stores/useTrackedItemsStore`) for the open pull |
| `capabilities` | `useCapabilities(context)`: `sourceControl.capabilities(context)` in an effect |
| `currentSessionTitle` | `useSession(currentSessionId, …)` (`@/sync/sync-context`) title; the current session id itself comes from the shared `useSessionUIStore` |
| `SourceBoardPullLinks` / `SourceBoardReviewDraft` `openPull`, `diffServing`, `mobile`, `draftCount`, `draftAuthor` | `useOpenPull` (`rememberReviewWriteAccess`, `resolvePullLinkTarget`, the UI, pull-selection and walkthrough stores, `useMobileAppActions`), `useChangeRequestDiffServing`, `useMobileAppActions`, `useChangeRequestReview` with `reviewDraftCount` |

## Fixture states not reachable in both fixtures

- The Attach menu's current-session item: React reads the session id from `useSessionUIStore` and the title from `useSession` (sync context). The store is global, so setting it would add an Attach button to every other state. Its behavior stays held by the props' contract.

## Needs from other units

None.
