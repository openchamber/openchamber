# walkthrough-view registration

### packages/nsh/harness/Harness.tsx

```tsx
import { WalkthroughViewFixture } from "./fixtures/walkthrough-view";
  ["walkthrough-view", WalkthroughViewFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { WalkthroughViewFixture } from "./walkthrough-view";
  ["walkthrough-view", WalkthroughViewFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/walkthrough/WalkthroughView.tsx": {
      "module": "src/ui/walkthrough-view.tsx",
      "exports": {
        "WalkthroughView": "WalkthroughView"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "arrow-left-right",
  "git-commit",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_left_right from "./arrow-left-right.svg";
import icon_git_commit from "./git-commit.svg";
  "arrow-left-right": icon_arrow_left_right,
  "git-commit": icon_git_commit,
```

### packages/nsh/DOCUMENTATION.md

```md
| Walkthrough view | `views/walkthrough/WalkthroughView.tsx` | `src/ui/walkthrough-view.tsx`: the repository switcher, working tree/branch/commit/change request sources, generation, notes, search, reviewed files and the resizable contents | The comparison, repository, walkthrough review and find hooks are supplied by the host. Unsupported change-request diffs and unresolved source selections do not start review reads. |
```

## Lifted props

- `repository` is `useNestedGitDirectory` plus `useIsGitRepo`, including discovery, selected repository, and unreadable errors. `onSelectRepository` and `onRetryDiscovery` carry the repository store actions. `currentBranch`, `branches`, `defaultBranches` and `runtimeKey` are the resolved Git status/catalog/state values.
- `branchComparison`, `commitComparison`, and `prComparison` are the results of the three comparison hooks. `onCompare` tells their owner which directory and comparison scopes are in view. The owner requests Git summaries and refreshes them on that runtime. `onSelectBase` and `onClearBase` carry the Git base override actions.
- `readContext`, `offersChangeRequests`, and `changeRequestTerm` come from `useRepositoryBinding`, the registry's diff serving capability, and its provider terminology. A known unsupported change request never enables review loading or generation. Branch PR tracking runs in the host.
- `requestedTarget`, `requestTarget`, and `clearRequestedTarget` are the store's directory-scoped target and commands. `review` is `useWalkthroughReview`'s result for the request reported by `onReview`. The host preserves its runtime, directory and target identity. Absence means no review controller has returned a body yet.
- `comparisonReview` is `useComparisonReview`'s result. Pass its context to the stream's review-comment path and the review object to its submit control. `commentOrigin` is `diffCommentOriginFromTarget(target)` for the same target.
- `reviewedFiles` and `find` are the results of `useWalkthroughReviewedFiles` and `useWalkthroughFind`; the host updates the find scope when `showReviewedFiles` changes. The review and find controller own active stops, reveal requests, match selection, and the history of visited stops.
- `panelDirectory` is the effective directory for opening Changes. `inPanelHeader` is the header slot context. `headerFit` is the toolbar fitter's measured outcome (`full`, `compact`, `tight`, `minimal`, `narrow`). The table of contents uses native layout measurement at 720 pt and the UI store for its persisted width.

## Needs from other units

- Branch, commit and pull request comparison selectors, the two repository state units, the nested repository picker and the context panel header slot keep their React props.
- `walkthrough-controls` owns generation, export, language, model, the step chooser and More. It consumes the resolved `WalkthroughReview` and the model picker accepts the compact icon-only state.
- `walkthrough-toc`, `walkthrough-stream`, `walkthrough-blocker`, `walkthrough-stages`, `diff-find-bar` and `review-submit-button` keep their React props. The stream receives the comparison-review value explicitly where React resolves it through `ChangeRequestReviewContext`.

## Controls

- The source trigger opens a radio menu by keyboard or press. Arrow keys and Ctrl+P/N browse the options, Enter commits and Escape returns focus without applying a selection. The repository picker changes the shared Git target before review loads begin.
- Previous, Next, Guide and More carry their own accessible names. Previous and Next follow the interface direction. The contents handle uses logical left and right, with Shift for 40 pt. A pointer drag uses the same bounds. The adjustable role exposes the limits and current width on native platforms.
- Find, generation, export, review submission, model/language and the unreviewed toggle belong to their existing units. They retain the main review's dataset and do not start work when a required comparison is missing.
