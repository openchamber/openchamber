# reference-reviews registration

## packages/nsh/harness/Harness.tsx

```
import { ReferenceReviewsFixture } from "./fixtures/reference-reviews";
  ["reference-reviews", ReferenceReviewsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { ReferenceReviewsFixture } from "./reference-reviews";
  ["reference-reviews", ReferenceReviewsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/references/ReferenceReviews.tsx": {
      "module": "src/ui/reference-reviews.tsx",
      "exports": {
        "ReferenceReviews": "ReferenceReviews",
        "ReviewerRows": "ReviewerRows"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Reference reviews | `references/ReferenceReviews.tsx`, `reviewDismissal.ts`, `reviewerEntries.ts`, `lib/source-control/reviewDismissal.ts` (shared) | `src/ui/reference-reviews.tsx` on the ported dropdown menu, tooltip, dialog, textarea, button, toast, `reference-meta-editors` and `reviewer-chip`: the review decision, the merged reviewer rows, the "none" note, a per-review actions menu (dismiss with a required reason, withdraw your own approval, restore a dismissed review) where the provider and the viewer allow it, Cmd/Ctrl+Return in the reason confirms | The dismiss reason field drops `rows={3}` (the ported textarea sizes to its text). The actions trigger is a view with the button role (React's `button` inside a Radix trigger). Fixture note: the two dismiss modes use two provider ids (`github`, `gitlab`) so React's registry store can hold both descriptors at once |
```

## Lifted props

On `ReferenceReviews` (passed down to `ReviewerRows`):

- `sourceControlProvider?: SourceControlProviderDescriptor` — `useSourceControlProvider(reference.provider)` (`lib/source-control/providers/registry`, not admitted). Absent: no dismiss mode, no restore.
- `sourceControlAuthEntry?` — `useSourceControlAuthEntry(context)` (`stores/useSourceControlAuthStore`, not admitted). Absent: no viewer, so no actions.
- `changeRequestDismissReview?` — `useRuntimeAPIs().sourceControl.changeRequestDismissReview` (`hooks/useRuntimeAPIs`). Absent: every write fails with its toast.
- `newMutationKey?: () => string` — `components/sourceBoard/mutationKey` (not admitted). Absent: the current time as the key.

## Needs from other units

- `reference-meta-editors` (not written yet): `MetaRow` (`label`, children).
- `reviewer-chip` (not written yet): `ReviewerState` (`person`, `state`).

## Fixture notes

The provider registry and the auth store are keyed by provider in React, so the states that need a different provider answer use their own provider id (`provider`): `no-viewer` (`bitbucket`, no connected account) and `no-mode` (`gitea`, no dismissal mode). `history` holds a dismissal newer than an approval (only Restore) and an approval newer than a dismissal (only Dismiss); `refused` is a pull whose host refuses the dismissal; `unread` keeps the requested reviewers without review records. The React fixture tags the open menu's items (`<state>-<login>-dismiss|restore|withdraw`) and the dismiss dialog with its buttons from the trigger last pressed or focused, so `PortalsInFixture` adopts them and the interactions find the same ids on both sides. `failWrite` is an NSH-only test parameter for the failed write; React's own test covers the toast.
