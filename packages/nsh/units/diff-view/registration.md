# Diff view

## packages/nsh/harness/Harness.tsx

```tsx
import { DiffViewFixture, diffViewVariants } from "./fixtures/diff-view";
  ["diff-view", DiffViewFixture],
  ...diffViewVariants,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { DiffViewFixture, diffViewVariants } from "./diff-view";
  ["diff-view", DiffViewFixture],
  ...diffViewVariants,
```

## packages/nsh/ui-units.json

```json
    "components/views/DiffView.tsx": {
      "module": "src/ui/diff-view.tsx",
      "exports": {
        "DiffView": "DiffView",
        "MultiFileDiffEntry": "MultiFileDiffEntry"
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
| Diff view | `components/views/DiffView.tsx` | `src/ui/diff-view.tsx`: diff toolbar, comparison states, file navigation and stacked diff entries | The owner supplies Git and turn snapshots, resolved comparison selectors, review actions and the viewport adapter. |
```

## Lifted props

| Prop | React owner |
|---|---|
| `effectiveDirectory`, `repositoryPicker` | `useEffectiveDirectory` and `useNestedGitDirectory`. The picker gets the effective root and the repository select action from the owner. |
| `contentState`, `unreadableStateProps` | `useGitStore`, `useRepositoryBinding`, `useDiffViewComparisons`, `useLastTurnDiff`, and turn navigation distinguish unavailable, loading, failed, and ready data. An unavailable PR must carry the actual provider presentation and no retry. |
| `changedFiles`, `scopeSelector`, `branchComparison`, `commitComparison`, `pullRequestComparison`, `qualifiedBranchBase`, `prRefresh` | `useDiffViewComparisons` supplies scope counts, the resolved branch, commit and PR data, and the callbacks for switching or refreshing them. A scope change resets historical turn navigation at the owner. |
| `isMobile`, `isMobileLayout`, `wide`, `isVSCode` | The device and host results control scope visibility and file navigation. |
| `toolbar`, `treeMode`, `treeProps`, `fileTreeWidth`, `onFileTreeWidthChange` | The UI preferences, projected tree rows and persisted pane width. Horizontal keys and pointer movement change the size through the native resize handle. |
| `selectedFile`, `onSelectFile`, `expandedFiles`, `mountedFiles`, `pinnedFiles`, `nearFiles`, `onExpand`, `onExpandAll`, `onLiveChange`, `registerPlaceholder`, `onScrollRef` | `useDiffViewNavigation`, `useDiffViewFileSelection`, `useDiffViewStackedViewport`, `useDiffViewScrollAlignment`, `useDiffViewStackedEntries`, and `useStackedLiveRows`. The owner restores requested file, header alignment, and scroll anchors, supplies the initial unreviewed expansion policy, and handles read windows. |
| `reviewedPaths`, `onToggleReviewed` | `useDiffReviewedFiles` supplies the review marks and mutation. The native view filters its current files by those marks. |
| `entryProps` | `useDiffViewRefresh`, `useDiffViewComparisons`, `useDiffViewEditor`, and `useDiffViewFind` supply per-file cache and comparison data, staged state, revision, active find result, ref registration, line navigation, and local or remote actions. The owner also provides review/comment origin and write access. |
| `find` | The search bar receives the current result and navigation callbacks, and the owner opens it on the native find shortcut. |
| `reviewSubmit`, `showReviewAction`, `reviewFlow` | `useChangeRequestReview` and `useReviewFlowStart` supply the remote review button or local review confirmation. |
| `showWalkthroughButton`, `openWalkthrough` | `useWalkthroughStore` and the context panel owner select the correct source and project, including a foreign directory. |

## Needs from other units

- The native toolbar, find bar, branch and commit selectors, PR and repository selectors, error panels and file navigation retain their own controls and rendering. Several are absent from the writer base.
- `StackedDiffWindow` and `MultiFileDiffEntry` use native refs. Browser-only scrollbar mutation observation and DOM scroll anchors are not copied into the unit; the viewport owner adapts to the native scroll ref and the real element refs reported by the entries.
- `GitRepositoryUnreadableState` owns the directory recheck and its in-flight state. `ChangeRequestDiffUnavailable` owns provider terminology and capability text.

## React test coverage

`DiffView.test.ts` exercises the admitted patch helper for the first added line, a deletion-only hunk, and a binary diff. The native test runs those exact cases against the same helper. `DiffView.prDiff.test.tsx` exercises an unsupported change-request host. The React fixture mounts the actual view with the provider descriptor and mocked API, and the native test checks the text, absent Retry control and absent walkthrough action. Native comparison entry reads are supplied by the owner and are not issued by the unavailable-state renderer.
