## `packages/nsh/harness/Harness.tsx`

```tsx
import { CommitComparisonSelectorFixture, commitComparisonSelectorFixtures } from "./fixtures/commit-comparison-selector";
  ["commit-comparison-selector", CommitComparisonSelectorFixture],
  ...commitComparisonSelectorFixtures,
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { CommitComparisonSelectorFixture, commitComparisonSelectorFixtures } from "./commit-comparison-selector";
  ["commit-comparison-selector", CommitComparisonSelectorFixture],
  ...commitComparisonSelectorFixtures,
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/CommitComparisonSelector.tsx": {
      "module": "src/ui/commit-comparison-selector.tsx",
      "exports": {
        "CommitComparisonSelector": "CommitComparisonSelector"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "git-commit",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_git_commit from "./git-commit.svg";
  "git-commit": icon_git_commit,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Commit comparison selector | `packages/ui/src/components/views/git/CommitComparisonSelector.tsx` | `src/ui/commit-comparison-selector.tsx` | The web-only mobile trigger attribute is represented by the native mobile trigger size. Native buttons expose a generic popup hint and the sheet itself exposes the dialog role. Tab in the anchored picker dismisses it through the native menu. |
```

## Lifted props

- `tabletLayoutEnabled` supplies `useTabletLayout().enabled` from `packages/ui/src/lib/device.ts`. Without a value, NSH uses the pad idiom or a 600-point minimum short side.

The admitted UI store supplies the clock preference. NSH's locale formatters supply the date and time display from `packages/ui/src/lib/timeFormat.ts`.

## Needs from other units

- `command` exposes an item-driven API. The selector supplies ranked items and renders their metadata through `renderItem`. Loading and error content sit below its search row because the landed command has no slot for replacing the list with custom content.
- `button` does not expose a popup hint, expanded state, or an attached tooltip. The trigger uses the native popup button with the landed dropdown trigger's classes and edges. Retry uses the landed button.
- `dropdown-menu` follows the native menu's Tab dismissal, so Tab from the anchored search field does not move to Retry.

## Fixture captures

The main fixture captures the closed, selected, narrow, and mirrored triggers and the open results. Capture the additional popups with `commit-comparison-selector-loading`, `commit-comparison-selector-error`, `commit-comparison-selector-empty`, `commit-comparison-selector-tablet`, `commit-comparison-selector-phone`, and `commit-comparison-selector-rtl`. Each capture opens one popup so it keeps its own focus and the phone backdrop cannot cover the other states. The React fixture opens the actual trigger, reads the 24-hour preference from the UI store, and sets the phone fixture's JS viewport width so `useTabletLayout()` chooses the sheet even on a desktop capture. The RTL capture uses the Arabic catalog in both runtimes.
