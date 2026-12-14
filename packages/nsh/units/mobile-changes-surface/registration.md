# mobile-changes-surface registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileChangesSurfaceFixture } from "./fixtures/mobile-changes-surface";
  ["mobile-changes-surface", MobileChangesSurfaceFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileChangesSurfaceFixture } from "./mobile-changes-surface";
  ["mobile-changes-surface", MobileChangesSurfaceFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/MobileChangesSurface.tsx": {
      "module": "src/ui/mobile-changes-surface.tsx",
      "exports": {
        "MobileChangesSurface": "MobileChangesSurface",
        "MobileChangesPane": "MobileChangesPane"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "search-eye",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_search_eye from "./search-eye.svg";
  "search-eye": icon_search_eye,
```

## packages/nsh/DOCUMENTATION.md

```md
| MobileChangesSurface / MobileChangesPane | `apps/MobileChangesSurface.tsx` → `src/ui/mobile-changes-surface.tsx` | The host supplies repository discovery, working groups and actions, comparison data, and review and Git operation state. |
```

## Lifted props

- `rootDirectory`, `spacePreparing`, `requestedRepository`, and `repository` come from `useEffectiveDirectory`, `useDraftRemoteTarget`, `usePullRequestSelectionStore`, and `useProjectRepositories`. The host's activation callback updates repository ownership.
- `model` owns the outputs of `useGitStore`, `useMobileWorkingChanges`, `useMobileChangesReview`, `useMobileTurnFiles`, `useCommentJumpComparison`, and the branch, commit, and pull request comparison hooks. Working groups carry repository-scoped actions and rows; `readDiff` receives the repository, relative path, and stage. Comparisons carry their source key, revision, loading, error, and cancellable diff reads. The turn snapshot is the result of the currently requested turn, including its read status.
- Git network operations, publication confirmation, identity selection, operation banners, and commit drafts remain scoped to the repository in the host. Their props and callbacks come from the corresponding React hooks and runtime APIs. `onActivate`, `readStatus`, and `openFile` provide the runtime actions for direct file requests.

## Needs from other units

- The working changes panel owns scroll memory, row action and menu semantics, and confirmation UI; the host supplies the exact working groups, rows, and action callbacks.
- The diff detail owns the whole-file comment editor, full-context scroll targets, the review toggle, and the back button. The comparison list owns per-file row focus and accessibility. Git, branch, commit, source control, publication, and review dialogs use their registered dependencies.

## Remaining coverage

The fixtures cover repository discovery, working details, missing files, the empty commit comparison, close, and switching to an empty last turn. Live Git mutations, complete working-list repository grouping, non-empty comparisons, comment jumps, review submission, and network-operation dialogs still need paired fixture states and behavior assertions at the host integration.
