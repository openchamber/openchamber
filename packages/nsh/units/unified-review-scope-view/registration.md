# unified-review-scope-view registration

### packages/nsh/harness/Harness.tsx

```ts
import { UnifiedReviewScopeViewFixture } from "./fixtures/unified-review-scope-view";
  ["unified-review-scope-view", UnifiedReviewScopeViewFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { UnifiedReviewScopeViewFixture } from "./unified-review-scope-view";
  ["unified-review-scope-view", UnifiedReviewScopeViewFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/git/UnifiedReviewScopeView.tsx": {
      "module": "src/ui/unified-review-scope-view.tsx",
      "exports": {
        "UnifiedReviewScopeView": "UnifiedReviewScopeView"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "search-eye",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_search_eye from "./search-eye.svg";
  "search-eye": icon_search_eye,
```

### packages/nsh/DOCUMENTATION.md

```md
| unified-review-scope-view | `components/views/git/UnifiedReviewScopeView.tsx` | `src/ui/unified-review-scope-view.tsx` | Hosts turn, branch, commit and change request comparisons. The runtime owner supplies loaded comparisons, comment jumps and review data. Wide panels use a file tree and one diff; narrow panels expand successive files in the accordion. Commit and change request drill headers return to the selected row in their lists. |
```

## Lifted props

- `comparisons`, `onFetchPathsChange`, `onLiveRowChange` and `onCommitLimitChange`: results and requests for `useDiffViewComparisons`, with the selected paths from the wide pane or the expanded rows from the accordion. The owner scopes reads to the active runtime, repository and comparison, and preserves errors separately from successful empty results.
- `selectedTurn` and `latestTurnFileCount`: `useSelectedTurnDiff` and `useLastTurnDiff`. With no owner, the view has no historical turn selected.
- `primaryRemote`, `providerDescriptor` and `changeRequestReference`: repository binding and provider registry presentation. A missing reference uses the pull request number; a missing primary remote leaves the automatic selector without a preferred remote.
- `isVSCode`, `reviewFolded` and `onOpenWalkthrough`: runtime capability, toolbar-fit result and the owner action that opens the walkthrough with its source and repository. No fit is folded by default.
- `reviewedPaths` and `onToggleReviewed`: `useDiffReviewedFiles`. Default paths are empty. The owner supplies the updated set after a toggle.
- `revealRequest`, `onLeaveCommentJump`, `onFinishCommentJump`, `showsWholeFile`, `find`, `findRevealKey` and `entryActions`: comment-jump and find results (including full context and mounted viewer callbacks). An absent find is closed; an absent request leaves file selection at its ordinary default.
- `openingEditorFilePath`, `onOpenInEditor` and `onRetryComparisonDiff`: `useDiffViewEditor`. With no owner, no editor request is in flight.

## Needs from other units

- Native list, toolbar, review, diff, find and dialog units retain their individual controls. Review and walkthrough actions are named buttons. The review button is disabled while submitting. Retry keeps its button label and callback; the accordion retains each file's expansion state.
- The stepping test maps the React stepping case to expanded flags, actual clipped layout and review marks in the narrow accordion. Focus-specific review shortcuts, configurable bindings, and wide tree-order stepping still need integration. The root uses native focus and section refs rather than DOM virtual-root markers, and advances only when a next file exists.
- Whole-file comments can be passed to each diff through `entryActions`; the React change-request review context for inline draft comments still needs a native provider.
- The reference fixture feeds the original React component with runtime responses. Provider-backed review submission and detailed find states still need matching fixture inputs once their native owners land.

## Configurable stepping

`bindFileStepping` is the shortcut registry's binding of `diff_next_file`, `diff_previous_file` and `diff_review_next_file` (React: `useReviewScopeDiffNavigation` through `useChangedFileStepping`'s `useKeybinds`). The view hands it its step and review-and-advance handlers in tree order (wide) or list order (narrow); the owner calls them on the user's configured keys. Absent, the view binds the registry's default keys itself (Alt+Down, Alt+Up, Alt+Shift+Down). The production owner, `src/app/git/GitScreen.tsx`, passes it, shared with the working changes; The keys are bound while the view is visible, wherever the focus is, as React's registry handlers are; a text field with focus or any open dialog (`dialogOpen()` from `src/ui/dialog/open-dialogs.ts`, held by every open `DialogContent`) declines them, as React's `canStep` skips inputs, editable text and anything inside `[role="dialog"]`. A dialog drawn with `nsh/base`'s `Dialog` directly, not through `src/ui/dialog`, is not counted.

Still held for fixture proof: provider-backed review and comments, detailed find, focus-specific shortcuts and wide tree-order stepping have no fixture state on both sides yet.
