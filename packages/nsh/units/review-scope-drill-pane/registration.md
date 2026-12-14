# review-scope-drill-pane registration

## packages/nsh/harness/Harness.tsx

```
import { ReviewScopeDrillPaneFixture } from "./fixtures/review-scope-drill-pane";
  ["review-scope-drill-pane", ReviewScopeDrillPaneFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { ReviewScopeDrillPaneFixture } from "./review-scope-drill-pane";
  ["review-scope-drill-pane", ReviewScopeDrillPaneFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/ReviewScopeDrillPane.tsx": {
      "module": "src/ui/review-scope-drill-pane.tsx",
      "exports": {
        "ReviewScopeDrillPane": "ReviewScopeDrillPane"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ReviewScopeDrillPane | `components/views/git/ReviewScopeDrillPane.tsx` | `src/ui/review-scope-drill-pane.tsx` | A layout switch ported as is; a `null`, `undefined`, `false` or empty-string node counts as absent, as React's truthiness checks do. |
```

## Lifted props

None.

## Needs from other units

- `git-sidebar-column` (not written yet): `GitSidebarColumn` with React's `className` and children.

## Fixture notes

The narrow, undrilled pane returns its `list` with no element of its own, so both fixtures wrap each state in a column that carries the state's test ID.
