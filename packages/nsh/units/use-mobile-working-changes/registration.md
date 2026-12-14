# use-mobile-working-changes registration

## packages/nsh/harness/Harness.tsx

```tsx
import { UseMobileWorkingChangesFixture } from "./fixtures/use-mobile-working-changes";
  ["use-mobile-working-changes", UseMobileWorkingChangesFixture],
  ["use-mobile-working-changes-uk", UseMobileWorkingChangesFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { UseMobileWorkingChangesFixture } from "./use-mobile-working-changes";
  ["use-mobile-working-changes", UseMobileWorkingChangesFixture],
  ["use-mobile-working-changes-uk", UseMobileWorkingChangesFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/useMobileWorkingChanges.tsx": {
      "module": "src/ui/use-mobile-working-changes.tsx",
      "exports": {
        "useMobileWorkingChanges": "useMobileWorkingChanges"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile working changes | `apps/useMobileWorkingChanges.tsx` | `src/ui/use-mobile-working-changes.tsx` on `mobile-repository-rows`: single or named repository groups, rows, retry and clean-repository expansion, repository-scoped diff and file actions, revert progress, and full and partial revert results | The host supplies the Git operations and change-group builder. The React hook reads its stale selection set from the Git store; NSH takes it as a prop. |
```

## Lifted props

- `git` supplies `stageGitFile`, `stageGitFiles`, `unstageGitFile` and `unstageGitFiles` from `lib/gitApi`, `revertGitFile` from the runtime API, and `refresh` (React refreshes status and branches through the Git store).
- `useRepositoryChangeGroups` supplies the grouping hook with the same inputs and return type. The fixture uses admitted `buildWorkingChangeGroups` with the same staged/working file criteria as React.
- `staleCleared` supplies the directory set from `useStaleClearedSelections`; absent means no cleared selections.

## Needs from other units

- `mobile-repository-rows` exports `MobileRepositoryRow` and `MobileRepositoryListEnd`. The fixtures use their `testID` props to address the repository controls.

## React test mapping

`MobileChangesSurface.repositories.test.tsx` exercises this hook through the surface. The hook fixture covers named groups and clean-row expansion, activation for stage/unstage and diff, repository-scoped discard, bulk revert, named results, single and manually selected nested repositories, failed discovery, and retry. Commit and sync, deep links, conflict dialogs, review filtering, and comment paths are owned by the surface and its other hooks.
