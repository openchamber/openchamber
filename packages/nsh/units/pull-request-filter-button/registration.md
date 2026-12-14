## `packages/nsh/harness/Harness.tsx`

```tsx
import { PullRequestFilterButtonFixture } from "./fixtures/pull-request-filter-button";
  ["pull-request-filter-button", PullRequestFilterButtonFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { PullRequestFilterButtonFixture } from "./pull-request-filter-button";
  ["pull-request-filter-button", PullRequestFilterButtonFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/PullRequestFilterButton.tsx": {
      "module": "src/ui/pull-request-filter-button.tsx",
      "exports": {
        "PullRequestFilterButton": "PullRequestFilterButton"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Pull request filter button | `views/git/PullRequestFilterButton.tsx` | `src/ui/pull-request-filter-button.tsx`: status, people, repository, author and label filters on `ReferenceFilterPanel` | The caller supplies `filterChoices` from `pullRequestFilterChoices`; that module is outside the NSH allowlist. |
```

## Lifted props

- `filterChoices`: the result of `pullRequestFilterChoices(comparison.prs, comparison.filter)` in `packages/ui/src/components/views/git/pullRequestFilter.ts`. When omitted, the button behaves as if no rows were loaded. It still offers any selected repository, author or labels so the user can remove them.
- The NSH ports of `PullRequestComparisonSelector` and `PullRequestListPanel` need to supply this result when they render the button. Passing only `comparison` leaves newly loaded choices out of the panel.

## Needs from other units

- `reference-filter-panel` owns the icon trigger, tooltip text, hover and keyboard focus, the menu and mobile sheet, disabled groups, label search and all focus restoration and dismissal. This unit passes `appearance="icon"` and the same panel props as React. It also forwards `defaultOpen` for isolated open fixtures and `testID` as the prefix for these controls:

  | Element | ID relative to the prefix |
  |---|---|
  | Trigger button | Prefix itself |
  | Menu or sheet | `-panel` |
  | Sheet close button | `-close` |
  | Status, people, repository and author options | `-group-${groupIndex}-option-${optionIndex}`, both zero-based in the rendered lists |
  | Label disclosure | `-labels` |
  | Label search | `-labels-search` |
  | Label option | `-label-${name}` |
  | Clear labels option | `-labels-clear` |
  | Clear filters action | `-clear-all` |

## Fixture coverage

The default fixture shows the closed states together. Pass the full state ID as `state` to either fixture for an isolated frame, including an initially open panel or the Arabic catalog. The interaction scripts open the real menu or sheet. The React fixture tags controls after they mount. Its frame is the dropdown portal container, and the mobile overlay root is attached under the fixture so the dump includes the sheet.

The button has no loading or error view. It receives local labels only, so the panel's provider loading and error views are outside this unit. No React test file targets the button. The option tests cover the adjacent helper's distinct choices and missing selections where they show up in the button; its host and row filtering tests remain with that helper.
