# pull-request-comparison-selector registration

## packages/nsh/harness/Harness.tsx

```tsx
import { PullRequestComparisonSelectorFixture } from "./fixtures/pull-request-comparison-selector";
```

```tsx
  ["pull-request-comparison-selector", PullRequestComparisonSelectorFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { PullRequestComparisonSelectorFixture } from "./pull-request-comparison-selector";
```

```ts
  ["pull-request-comparison-selector", PullRequestComparisonSelectorFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/PullRequestComparisonSelector.tsx": {
      "module": "src/ui/pull-request-comparison-selector.tsx",
      "exports": {
        "PullRequestComparisonSelector": "PullRequestComparisonSelector"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| PullRequestComparisonSelector | `components/views/git/PullRequestComparisonSelector.tsx` | `src/ui/pull-request-comparison-selector.tsx`: the diff view's pull request picker: a trigger named by the picked pull request and its short revision (the project in its tooltip), a searchable list (reference and title, project and branches, a check on the picked one) with the filter button beside the search, loading and first-page error (retry) states, the partial-list note with retry, load more, revalidating on open and resetting the search and filter on close; a sheet on a phone, an anchored menu on a tablet and desktop | `comparison` is a model the host builds from `usePullRequestComparison` (not in `shared-modules.json`): React's fields this unit reads, with `resetFilter()` for `setFilter(DEFAULT_PULL_REQUEST_FILTER)` (`components/views/git/pullRequestFilter` is not shared). The provider descriptor defaults to `unknownProviderDescriptor(provider)`; the host passes the registry's descriptor. `revisionSuffix` (`lib/diff/pullRequestDiff`, not shared) is a one-line copy. The list's keys are taken by `keymap` bindings while it has focus, so key presses in the filter neither pick nor close (React stops their propagation). The list's height cap on a phone is 24rem (React also caps it at 45dvh) |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `comparison: PullRequestComparison` | `ReturnType<typeof usePullRequestComparison>` (`hooks/usePullRequestComparison`), with `resetFilter` for `setFilter(DEFAULT_PULL_REQUEST_FILTER)` |
| `tablet?: boolean` (default `false`) | `useTabletLayout().enabled` (`lib/device`) |
| `descriptor?: SourceControlProviderDescriptor` | `useSourceControlProvider(comparison.provider)` (`lib/source-control/providers/registry`) |
| `filterChoices?` | `pullRequestFilterChoices(comparison.prs, comparison.filter)` of `components/views/git/pullRequestFilter` (not in `shared-modules.json`), forwarded to `PullRequestFilterButton`, which React computes there. The caller computes it from the comparison it passes; absent, the filter button keeps only the applied repository and author, so no repository, author or label group appears. The fixture's `network` state passes the choices of its three requests from two repositories |

## Needs from other units

- `pull-request-filter-button` (not written yet): `PullRequestFilterButton` with `comparison` (this unit's `PullRequestComparison`, plus the filter fields it reads: `filter`, `setFilter`, `stateQualifier`, `peopleQualifier`, `prs`) and `mobile`.
