# use-commit-actions registration

The default fixture opens the empty branch form. The other starting states are
registered by ID so each native overlay has its own window. The narrow state
uses a 350 px viewport in the behavior test. `interactions.json` supplies the
typed, busy, failure, and completed states through the hook's own controls.
The web dialog renders its close label as screen-reader-only text. When the
reference dump includes that text, check it against the native accessible name.

## Lifted props

- `git?: Partial<Pick<GitAPI, "checkoutCommit" | "createBranch" | "cherryPick" | "revertCommit" | "resetToCommit">>` supplies the Git capabilities from `@/hooks/useRuntimeAPIs`. Absent capabilities report unavailable and their mutation handlers do nothing. `canMutate` still reflects the directory.

## Needs from other units

- `dialog/dialog.tsx`: a translated close-button accessibility label. The shared dialog currently supplies `Close` in every locale.
- `input/input.tsx`: expose `submitBehavior="submit"` so Return keeps focus when the branch form stays open. The input wrapper owns `testID`; the native interaction driver needs to resolve that ID to its editable descendant, as `nsh/test` does.

## packages/nsh/harness/Harness.tsx

```tsx
import { UseCommitActionsFixture } from "./fixtures/use-commit-actions";
import { useCommitActionsStates } from "../src/ui/use-commit-actions.states";
  ["use-commit-actions", UseCommitActionsFixture],
  ...useCommitActionsStates.map(({ id }) => [id, UseCommitActionsFixture] as const),
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { useCommitActionsStates } from "../../../src/ui/use-commit-actions.states";
import { UseCommitActionsFixture } from "./use-commit-actions";
  ["use-commit-actions", UseCommitActionsFixture],
  ...useCommitActionsStates.map(({ id }) => [id, UseCommitActionsFixture] as const),
```

## packages/nsh/ui-units.json

```json
    "components/views/git/useCommitActions.tsx": {
      "module": "src/ui/use-commit-actions.tsx",
      "exports": {},
      "values": {
        "useCommitActions": "useCommitActions",
        "CommitActionsController": "CommitActionsController",
        "CommitConflictResult": "CommitConflictResult"
      },
      "hand": true
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Commit actions | `views/git/useCommitActions.tsx` | `src/ui/use-commit-actions.tsx`: Git capabilities, confirmation and branch dialogs, conflict reporting and toasts | Native input submission replaces the HTML form; the shared input blurs on Return. The host supplies Git capabilities. The shared native dialog's close button has a fixed English accessibility label. |
```
