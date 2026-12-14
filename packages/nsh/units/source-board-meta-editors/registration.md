# source-board-meta-editors registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SourceBoardMetaEditorsFixture } from "./fixtures/source-board-meta-editors";
```

```tsx
  ["source-board-meta-editors", SourceBoardMetaEditorsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SourceBoardMetaEditorsFixture } from "./source-board-meta-editors";
```

```ts
  ["source-board-meta-editors", SourceBoardMetaEditorsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sourceBoard/SourceBoardMetaEditors.tsx": {
      "module": "src/ui/source-board-meta-editors.tsx",
      "exports": {
        "SourceBoardLabels": "SourceBoardLabels",
        "SourceBoardReviewerPicker": "SourceBoardReviewerPicker",
        "SourceBoardBase": "SourceBoardBase",
        "SourceBoardAssignees": "SourceBoardAssignees"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Source board meta editors | `sourceBoard/SourceBoardMetaEditors.tsx` | `src/ui/source-board-meta-editors.tsx`: `SourceBoardLabels` (None, chips, the picker writing through the change request, discussion or issue call), `SourceBoardReviewerPicker` (spinner while the detail loads, nothing on a closed change request or a failed read, the PR author left out where the provider forbids it), `SourceBoardBase` (busy on its own write, disabled while another write holds the change request), `SourceBoardAssignees` (Unassigned, spinner, read only without write access or candidates); every save refreshes and a refused one toasts with the host's message | The runtime API, the provider descriptor, the mutation key, the shared change request write lock, the assignee candidate read and the default label write record are lifted props (see the unit's `registration.md`) |
```

## Lifted props

Every exported component takes these:

| Prop | Stands for |
|---|---|
| `sourceControl` | `useRuntimeAPIs().sourceControl` (`hooks/useRuntimeAPIs.ts`); absent, pickers list nothing and saves send nothing, then refresh as React does |
| `descriptor` | `useSourceControlProvider(reference.provider)` (`lib/source-control/providers/registry.ts`); absent, `unknownProviderDescriptor(provider)`, the registry's own fallback |
| `newMutationKey` | `newMutationKey` (`components/sourceBoard/mutationKey.ts`); absent, `crypto.randomUUID()` |

Per component:

| Component | Prop | Stands for |
|---|---|---|
| `SourceBoardLabels` | `onWritten` (React's own prop) | its React default `recordLabelWrite(reference, labels, null)` (`components/references/labelWrites.ts`) is not admitted; absent, nothing is recorded |
| `SourceBoardBase` | `write`, `claimWrite`, `releaseWrite` | `useChangeRequestWrite(pull)`, `claimChangeRequestWrite(pull, 'base')`, `releaseChangeRequestWrite(pull)` (`components/sourceBoard/changeRequestWrites.ts`); absent, the component holds its own write |
| `SourceBoardAssignees` | `assigneeCandidates`, `onAssigneeCandidates` | `useIssueAssigneeCandidates(context, owner, repo)` `candidates` / `setCandidates` (`hooks/useIssueAssigneeCandidates.ts`); absent, no candidates, so read only until the picker's own read |

## Needs from other units

- `source-board-choice-picker`: `SourceBoardChoicePicker` with React's props (`ariaLabel`, `searchPlaceholder`, `emptyText`, `selected`, `selectedChoices`, `loadChoices`, `onCommit`, `busy`, `disabled`, `sheet`, `single`) plus `testID` on its trigger; `BoardChoice` with `content` as `JSX.Element`.
- `reference-picker-row`: `ReferenceLabelChips` with `labels` and `testID`.
- `reviewer-chip`: `ReviewerPerson` with `person`.
