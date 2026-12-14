# pull-request-list-panel registration

## packages/nsh/harness/Harness.tsx

```
import { PullRequestListPanelFixture } from "./fixtures/pull-request-list-panel";
  ["pull-request-list-panel", PullRequestListPanelFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { PullRequestListPanelFixture } from "./pull-request-list-panel";
  ["pull-request-list-panel", PullRequestListPanelFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/PullRequestListPanel.tsx": {
      "module": "src/ui/pull-request-list-panel.tsx",
      "exports": {
        "PullRequestListPanel": "PullRequestListPanel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| PullRequestListPanel | `components/views/git/PullRequestListPanel.tsx` | `src/ui/pull-request-list-panel.tsx` | Every branch is React's: loading, error, empty, partial, the list (with an inline error, an inline partial retry, a filter that hides every row, load more, loading more, retry instead of load more after an error), and a selected row that takes the focus once when asked. The provider descriptor is a lifted prop (the registry is not shared); copy goes through the shared `changeRequestCopy`, so a merge-request provider reads its own words. `aria-current` is the row's selected state; the search's `title` is a row tooltip; `preventOverscroll` has no counterpart. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `descriptor` | `useSourceControlProvider(comparison.provider)` of `lib/source-control/providers/registry`; absent: `unknownProviderDescriptor(provider)`, the registry's own fallback, as React shows for a provider the registry does not list |
| `filterChoices` | `pullRequestFilterChoices(comparison.prs, comparison.filter)` of `components/views/git/pullRequestFilter` (not in `shared-modules.json`), forwarded to `PullRequestFilterButton`, which React computes there. The caller computes it from the comparison it passes; absent, the filter button keeps only the applied repository and author, so no repository, author or label group appears. The fixture's `network` state passes the choices of its requests from two repositories |

## Needs from other units

- `pull-request-filter-button` (not written yet): `PullRequestFilterButton` with `comparison`, `positionerClassName`.
- `input`: no `title`.

## Fixture notes

Both fixtures build the same `PullRequestComparison` objects (the hook's return shape) per state; the React fixture registers the merge-request descriptor in the provider registry and the NSH fixture passes it as `descriptor`.

## React tests mapped

`PullRequestComparisonSelector.filter.test.tsx` drives the comparison hook and the filter button (other units); its assertions about this panel, that only the visible rows show and in order, are the "filter that hides every row" and selection tests here.
